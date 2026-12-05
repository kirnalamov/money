"""Shared TLS settings for outgoing HTTP requests (MOEX, Smart-Lab, Yahoo, Binance, ...)."""
import ssl
from functools import lru_cache
from pathlib import Path

import certifi

# Moscow Exchange (iss.moex.com) and other Russian services are issued under the
# Russian Trusted Root CA, which is not part of certifi's (Mozilla) bundle. Without it
# every MOEX request fails with CERTIFICATE_VERIFY_FAILED and quotes/search for
# MOEX securities silently come back empty.
_EXTRA_ROOTS = Path(__file__).resolve().parent.parent / "certs" / "russian_trusted_root_ca.pem"


@lru_cache(maxsize=1)
def ssl_context() -> ssl.SSLContext:
    """certifi's public roots plus the Russian Trusted Root CA. Pass as httpx ``verify=``."""
    ctx = ssl.create_default_context(cafile=certifi.where())
    if _EXTRA_ROOTS.is_file():
        ctx.load_verify_locations(cafile=str(_EXTRA_ROOTS))
    return ctx
