"""Small client for any OpenAI-compatible chat endpoint with JSON-schema output."""

from __future__ import annotations

import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

import httpx


class LLMError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class Reply:
    text: str
    input_tokens: int
    output_tokens: int


class ChatModel(Protocol):
    name: str

    def complete(self, messages: list[dict[str, str]], schema: dict[str, Any]) -> Reply: ...


class OpenAICompatible:
    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        *,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        attempts: int = 3,
    ) -> None:
        self.name = model
        self._sleep = sleep
        self._attempts = attempts
        self._http = httpx.Client(
            base_url=base_url.rstrip("/") + "/",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=120,
            transport=transport,
        )

    @classmethod
    def from_env(cls) -> OpenAICompatible:
        names = ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL")
        values = [os.environ.get(n, "").strip() for n in names]
        missing = [n for n, v in zip(names, values, strict=True) if not v]
        if missing:
            raise LLMError(
                f"Live answers need {', '.join(missing)}. Any OpenAI-compatible endpoint works. "
                "To see recorded answers without a key, run: attribution-lab ask --recorded"
            )
        return cls(*values)

    def complete(self, messages: list[dict[str, str]], schema: dict[str, Any]) -> Reply:
        body = {
            "model": self.name,
            "messages": messages,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "next_step", "strict": True, "schema": schema},
            },
        }
        problem = ""
        for attempt in range(self._attempts):
            if attempt:
                self._sleep(2.0**attempt)
            try:
                response = self._http.post("chat/completions", json=body)
            except httpx.TransportError as error:
                problem = f"cannot reach the endpoint ({type(error).__name__})"
                continue
            if response.status_code == 429 or response.status_code >= 500:
                problem = f"the endpoint answered {response.status_code}"
                continue
            if response.status_code in (401, 403):
                raise LLMError("The endpoint refused the key. Check LLM_API_KEY.")
            if response.is_error:
                raise LLMError(
                    f"The endpoint answered {response.status_code}. Check LLM_MODEL and"
                    " that it supports response_format json_schema."
                )
            try:
                data = response.json()
                text = data["choices"][0]["message"]["content"]
                usage = data.get("usage") or {}
                return Reply(
                    str(text),
                    int(usage.get("prompt_tokens", 0)),
                    int(usage.get("completion_tokens", 0)),
                )
            except (KeyError, IndexError, TypeError, ValueError) as error:
                raise LLMError("The endpoint sent a reply in an unexpected shape.") from error
        raise LLMError(f"Gave up after {self._attempts} tries: {problem}.")
