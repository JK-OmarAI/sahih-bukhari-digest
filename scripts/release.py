"""Only supported release prep path. Online refresh is mandatory. No deployment."""
import os
import subprocess
import sys
from refresh import ROOT, refresh

if __name__ == "__main__":
    refresh()
    for cmd in ([sys.executable, "-B", "scripts/audit.py"],
                ["node", "build.mjs"], ["node", "build.mjs", "--check"],
                ["node", "scripts/check-source.mjs", "--online"],
                ["node", "--test", "test/digest.test.mjs"],
                [sys.executable, "-B", "test/source_test.py"]):
        subprocess.run(cmd, check=True, cwd=ROOT, timeout=150,
                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    print("Candidate only. Isolated mailbox test and owner cutover approval still required.")
