"""Run in a cleared, loopback-only sandbox: python3 SCRIPT PB BASE_HOOK CANDIDATE_HOOK.

Only the unmodified hook blobs and a synthetic projection of the role schema are
loaded. PB's stock runtime reads the synthetic config via the getenv fallback.
"""
import contextlib
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import time

PATH = '/backend/v1/nexo/curadoria/diagnostico-autenticacao'
ORIGIN = 'https://comercial.pmaisservicos.com.br'
PREVIEW_ORIGIN = 'https://backend-isolado-pmais-43b9c--preview.goskip.app'
BASE_URL = 'https://agents.pmaisservicos.com.br'
AGENT = 'nexo-curadoria-automatico'
PORT = 18944


def request(method, route, headers=None, body=None):
    conn = http.client.HTTPConnection('127.0.0.1', PORT, timeout=2)
    try:
        conn.request(method, route, json.dumps(body) if body is not None else None,
                     {'Content-Type': 'application/json', **(headers or {})})
        res = conn.getresponse()
        data = res.read()
        return res.status, json.loads(data) if data else None, res.getheader('Cache-Control')
    finally:
        conn.close()


def check(method, route, status, headers=None, body=None, code=None):
    actual, payload, cache = request(method, route, headers, body)
    assert actual == status, (method, route, actual, status)
    if code:
        assert payload == {'ok': status == 200, 'code': code}, (method, route, status)
        assert cache == 'no-store'
    return payload if payload is not None else {}


def challenge(origin, token, values, scope, skew=0):
    ts, nonce = str(int(time.time()) + skew), secrets.token_hex(24)
    proof = hmac.new(json.dumps(values, separators=(',', ':')).encode(),
                     f'pmais:nexo:curadoria:{scope}:config-match:v1.{ts}.{nonce}'.encode(),
                     hashlib.sha256).hexdigest()
    return {'Origin': origin, 'Authorization': token, 'X-PMais-Probe-Timestamp': ts,
            'X-PMais-Probe-Nonce': nonce, 'X-PMais-Probe-Proof': proof}


def main(pb, baseline, candidate):
    assert set(os.environ) <= {'HOME', 'LANG', 'PATH', 'LC_CTYPE', 'TMPDIR'}
    ip = '/usr/sbin/ip'
    assert [link['ifname'] for link in json.loads(subprocess.check_output([ip, '-j', 'link']))] == ['lo']
    for family in ('-4', '-6'):
        assert not subprocess.check_output([ip, family, 'route', 'show', 'table', 'main']).strip()
    assert subprocess.check_output([pb, '--version']).strip().endswith(b' version 0.36.9')
    base, new = Path(baseline).read_bytes(), Path(candidate).read_bytes()
    assert new.startswith(base), 'baseline hook bytes must be the exact prefix'
    prod = [BASE_URL, *(secrets.token_hex(24) for _ in range(3)), AGENT]
    preview = [BASE_URL + '/preview/nexo-hermes', *(secrets.token_hex(24) for _ in range(3)), AGENT]
    suffixes = ['AUTOMATIC_API_KEY', 'AUTOMATIC_HMAC_SECRET', 'AUTOMATIC_POLICY_SECRET', 'AUTOMATIC_AGENT_ID']
    names = ['PMAIS_CURADORIA_PROD_' + x for x in ['GATEWAY_URL', *suffixes]]
    preview_names = ['PMAIS_CURADORIA_' + x for x in ['PREVIEW_GATEWAY_URL', *suffixes]]
    env = {**os.environ, **dict(zip(preview_names, preview)), **dict(zip(names, prod))}
    admin, password = 'fixture@example.invalid', secrets.token_urlsafe(24)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        hooks = root / 'hooks'
        hooks.mkdir()
        args = [pb, '--dir', str(root / 'data'), '--hooksDir', str(hooks)]
        subprocess.run(args + ['superuser', 'upsert', admin, password],
                       check=True, stdout=subprocess.DEVNULL)

        @contextlib.contextmanager
        def serve(source, overrides=None):
            (hooks / 'core.pb.js').write_bytes(source)
            with subprocess.Popen(args + ['serve', f'--http=127.0.0.1:{PORT}'],
                                  env={**env, **(overrides or {})}, stdout=subprocess.DEVNULL) as p:
                try:
                    for _ in range(80):
                        if p.poll() is not None:
                            raise RuntimeError('PocketBase exited before readiness')
                        try:
                            if request('GET', '/api/health')[0] == 200:
                                break
                        except OSError:
                            pass
                        time.sleep(.05)
                    else:
                        raise RuntimeError('PocketBase did not become ready')
                    yield
                finally:
                    if p.poll() is None:
                        p.terminate()
                        p.wait(5)

        def snapshot():
            with contextlib.closing(sqlite3.connect(root / 'data/data.db')) as db:
                return tuple(db.iterdump())

        def login(collection, email):
            return check('POST', f'/api/collections/{collection}/auth-with-password', 200,
                         body={'identity': email, 'password': password})['token']

        route = PATH + '-producao'
        with serve(base):
            admin_token = login('_superusers', admin)
            ah = {'Authorization': admin_token}
            profiles = check('POST', '/api/collections', 200, ah, {
                'name': 'com_perfis', 'type': 'base', 'fields': [
                    {'name': 'slug', 'type': 'text'}, {'name': 'ativo', 'type': 'bool'}],
            })['id']
            check('PATCH', '/api/collections/users', 200, ah, {'fields': [
                {'name': 'ativo_comercial', 'type': 'bool'},
                {'name': 'perfil_id', 'type': 'relation', 'collectionId': profiles, 'maxSelect': 1},
            ]})
            tokens = []
            for i, (role, active, profile_active) in enumerate([
                ('superadministrador', True, True), ('leitura-executiva', True, True),
                ('superadministrador', False, True), ('superadministrador', True, False),
            ]):
                profile = check('POST', '/api/collections/com_perfis/records', 200, ah,
                                {'slug': role, 'ativo': profile_active})['id']
                email = f'operator{i}@example.invalid'
                check('POST', '/api/collections/users/records', 200, ah, {
                    'email': email, 'password': password, 'passwordConfirm': password,
                    'ativo_comercial': active, 'perfil_id': profile})
                tokens.append(login('users', email))
            check('GET', route, 404, challenge(ORIGIN, tokens[0], prod, 'production'))
            check('GET', PATH, 200, challenge(PREVIEW_ORIGIN, tokens[0], preview, 'preview'),
                  code='PREVIEW_CONFIG_MATCH')
            before = snapshot()

        with serve(new):
            headers = challenge(ORIGIN, tokens[0], prod, 'production')
            check('GET', route, 200, headers, code='PRODUCTION_CONFIG_MATCH')
            check('GET', PATH, 200, challenge(PREVIEW_ORIGIN, tokens[0], preview, 'preview'),
                  code='PREVIEW_CONFIG_MATCH')
            for token in ['', *tokens[1:], admin_token]:
                check('GET', route, 403, {**headers, 'Authorization': token}, code='DIAGNOSTICO_NAO_AUTORIZADO')
            for origin in ['', PREVIEW_ORIGIN, ORIGIN + '/', ORIGIN + '.invalid']:
                check('GET', route, 403, {**headers, 'Origin': origin}, code='DIAGNOSTICO_NAO_AUTORIZADO')
            for method in ('HEAD', 'POST'):
                assert request(method, route, headers)[0] in (404, 405)
            for skew in (-91, 100):
                check('GET', route, 400, challenge(ORIGIN, tokens[0], prod, 'production', skew),
                      code='DESAFIO_INVALIDO')
            check('GET', route, 400, {**headers, 'X-PMais-Probe-Nonce': 'x'}, code='DESAFIO_INVALIDO')
            for values, scope in [(prod, 'preview'), (preview, 'production'),
                                  ([prod[0], prod[1] + ' ', *prod[2:]], 'production')]:
                check('GET', route, 409, challenge(ORIGIN, tokens[0], values, scope),
                      code='PRODUCTION_CONFIG_DIVERGENTE')
            assert snapshot() == before

        for name, invalid in [(names[0], preview[0]), (names[0], BASE_URL + '/'),
                              (names[1], ''), (names[2], ''), (names[3], ''), (names[4], 'other-agent')]:
            with serve(new, {name: invalid}):
                check('GET', route, 503, challenge(ORIGIN, tokens[0], prod, 'production'),
                      code='PRODUCTION_CONFIG_INDISPONIVEL')
                assert snapshot() == before

        # In a throwaway hook only, simulate closure without changing the host clock.
        expired, count = re.subn(rb'now >= \d{10}', b'now >= 1000000000', new[len(base):])
        assert count == 1
        with serve(base + expired):
            check('GET', route, 404, challenge(ORIGIN, tokens[0], prod, 'production'),
                  code='DIAGNOSTICO_INDISPONIVEL')
            assert snapshot() == before

        with serve(base):
            check('GET', route, 404, challenge(ORIGIN, tokens[0], prod, 'production'))
            check('GET', PATH, 200, challenge(PREVIEW_ORIGIN, tokens[0], preview, 'preview'),
                  code='PREVIEW_CONFIG_MATCH')
            assert snapshot() == before
    print('PB 0.36.9: 404 -> role/origin/challenge gates and parity -> rollback 404; expiry, Preview and main DB verified')
    print('Hook SHA-256:', hashlib.sha256(new).hexdigest())


if __name__ == '__main__':
    main(*sys.argv[1:])
