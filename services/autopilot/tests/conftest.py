import os
import sys
import tempfile
from pathlib import Path

import pytest

_TMP = Path(tempfile.mkdtemp(prefix="ascend-test-"))
os.environ["DB_PATH"] = str(_TMP / "test.db")
os.environ["DATA_DIR"] = str(_TMP)
os.environ["RESUMES_DIR"] = str(_TMP / "resume")
os.environ["LLM_DISABLED"] = "1"
os.environ["LLM_CHAIN"] = "kilo"
os.environ["AUTOPILOT_SCHEDULER"] = "0"

(_TMP / "resume").mkdir(exist_ok=True)
(_TMP / "resume" / "Asha_CV.pdf").write_bytes(b"%PDF-1.4")
(_TMP / "resume" / "master_resume.yaml").write_text(
    """
cv:
  name: Asha Verma
  location: Jaipur, India (Open to Global Remote)
  email: asha@example.com
  phone: "+91 90000 00000"
  website: https://asha.example.com
  social_networks:
    - network: LinkedIn
      username: asha-verma
    - network: GitHub
      username: ashav
  sections:
    summary:
      - Backend engineer.
    experience:
      - company: PayCo
        position: Software Development Engineer-2
        start_date: 2020-02
        end_date: present
        highlights: [Built payments.]
    education:
      - institution: Example University
        area: Computer Science and Engineering
        degree: B.Tech
        end_date: 2020-06
""",
    encoding="utf-8",
)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import db  # noqa: E402

db.init()


@pytest.fixture()
def clean_profile():
    with db.tx() as conn:
        conn.execute("DELETE FROM profile")
        conn.execute("DELETE FROM answer_bank")
    yield
    with db.tx() as conn:
        conn.execute("DELETE FROM profile")
        conn.execute("DELETE FROM answer_bank")
