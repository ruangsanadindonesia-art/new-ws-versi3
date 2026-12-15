import os
import sys

# Modul backend (mis. upload_post) diimpor langsung; pastikan folder backend ada di sys.path.
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
