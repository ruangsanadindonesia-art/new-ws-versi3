from mcp_oauth import (
    metadata_authorization_server, metadata_resource, pkce_cocok, redirect_uri_valid, www_authenticate,
)

# Contoh resmi RFC 7636 Appendix B
VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"


def test_pkce_rfc7636_cocok():
    assert pkce_cocok(VERIFIER, CHALLENGE)


def test_pkce_salah_verifier_ditolak():
    assert not pkce_cocok(VERIFIER + "x", CHALLENGE)
    assert not pkce_cocok("pendek", CHALLENGE)
    assert not pkce_cocok("", CHALLENGE)


def test_redirect_uri():
    assert redirect_uri_valid("https://claude.ai/api/mcp/auth_callback")
    assert redirect_uri_valid("https://claude.com/api/mcp/auth_callback")
    assert redirect_uri_valid("http://localhost:33418/callback")
    assert not redirect_uri_valid("http://claude.ai/callback")
    assert not redirect_uri_valid("https://claude.ai/cb#fragment")
    assert not redirect_uri_valid("javascript:alert(1)")


def test_metadata_resource_menunjuk_endpoint_mcp():
    m = metadata_resource()
    assert m["resource"] == "https://workspace.ruangsanad.com/api/mcp"
    assert m["authorization_servers"] == ["https://workspace.ruangsanad.com"]


def test_metadata_authorization_server_mendukung_pkce_s256():
    m = metadata_authorization_server()
    assert m["code_challenge_methods_supported"] == ["S256"]
    assert m["registration_endpoint"].endswith("/api/mcp/oauth/register")
    assert m["token_endpoint"].endswith("/api/mcp/oauth/token")
    assert m["authorization_endpoint"].endswith("/api/mcp/oauth/authorize")


def test_www_authenticate_memuat_resource_metadata():
    h = www_authenticate()
    assert h.startswith("Bearer ")
    assert 'resource_metadata="https://workspace.ruangsanad.com/.well-known/oauth-protected-resource/api/mcp"' in h
