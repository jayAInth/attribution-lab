"""MCP server with the same read-only tools the agent uses."""

from __future__ import annotations

import functools
from collections.abc import Callable
from typing import Any

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from .tools import AttributionTools, ToolFailure


def build_server(tools: AttributionTools) -> MCPServer:
    server = MCPServer(
        "attribution-lab",
        instructions=(
            "Computed attribution results for one data set. Quote numbers exactly as returned. "
            "Credit is not proof that a channel caused a sale."
        ),
    )
    hints = ToolAnnotations(read_only_hint=True, idempotent_hint=True, open_world_hint=False)
    for name, function in tools.functions().items():
        server.add_tool(_readable_errors(function), name=name, annotations=hints)
    return server


def _readable_errors(function: Callable[..., Any]) -> Callable[..., Any]:
    @functools.wraps(function)
    def wrapped(*args: Any, **kwargs: Any) -> Any:
        try:
            return function(*args, **kwargs)
        except ToolFailure as error:
            raise ToolError(str(error)) from error

    return wrapped
