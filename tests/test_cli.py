import json

import pytest

from attribution_lab.cli import main


@pytest.fixture
def sample(tmp_path, capsys):
    path = tmp_path / "s.csv"
    assert main(["sample", "--contacts", "300", "--out", str(path)]) == 0
    assert "synthetic data" in capsys.readouterr().out
    return str(path)


def test_report_check_and_json(sample, capsys):
    assert main(["report", sample]) == 0
    text = capsys.readouterr().out
    assert "paid_social" in text
    assert "does not show what would have happened" in text
    assert main(["check", sample]) == 0
    assert "sales" in capsys.readouterr().out
    assert main(["report", sample, "--json"]) == 0
    models = json.loads(capsys.readouterr().out)["models"]
    assert len({sum(m["channels_cents"].values()) for m in models.values()}) == 1


def test_bad_file_lists_lines(tmp_path, capsys):
    path = tmp_path / "bad.csv"
    path.write_text("contact_id,timestamp,event\nc,yesterday,touch\n")
    assert main(["report", str(path)]) == 2
    assert "Line 2: cannot read the time 'yesterday'" in capsys.readouterr().err


def test_missing_file_and_missing_settings(sample, capsys, monkeypatch):
    assert main(["report", "nope.csv"]) == 1
    for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "HUBSPOT_ACCESS_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    assert main(["ask", sample, "Who wins?"]) == 1
    assert main(["hubspot-pull"]) == 1
    error = capsys.readouterr().err
    assert "nope.csv" in error
    assert "LLM_BASE_URL" in error
    assert "HUBSPOT_ACCESS_TOKEN" in error


def test_recorded_answers_need_no_key_and_say_so(capsys):
    assert main(["ask", "--recorded"]) == 0
    text = capsys.readouterr().out
    assert text.startswith("RECORDED ANSWERS, not live.")
    assert "return" in text or "stopped all webinars" in text
