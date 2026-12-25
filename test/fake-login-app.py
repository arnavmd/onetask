# Fake web app with a login page, for trying OneTask's setup guide and auto sign-in
# without a real account. Test-only login, never a real one.
#
#   python3 test/fake-login-app.py                    http://127.0.0.1:4812/  "Helpdesk"
#   python3 test/fake-login-app.py PORT TITLE USER PASSWORD
#
# Default test login: username "demo", password "demo-pass-123".
# In the setup guide: Add another web app, name Helpdesk, address http://127.0.0.1:4812/.
import sys, secrets
from urllib.parse import parse_qs
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
a = sys.argv[1:] + [None] * 4
PORT, TITLE, USER, PWD = int(a[0] or 4812), a[1] or 'Helpdesk', a[2] or 'demo', a[3] or 'demo-pass-123'
SESS = set()
def form(err=''):
    e = f'<div role="alert" class="error-message">{err}</div>' if err else ''
    return f'''<!doctype html><title>Sign in - {TITLE}</title><h1>{TITLE} sign in</h1>{e}
<form method="post" action="/login"><input type="text" name="username" placeholder="Username">
<input type="password" name="password" placeholder="Password"><button type="submit">Sign in</button></form>'''.encode()
HOME = f'<!doctype html><title>(3) {TITLE}</title><h1>{TITLE}</h1><p>Signed in. 3 open tickets.</p>'.encode()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): print(self.command, self.path, flush=True)
    def authed(self):
        c = self.headers.get('Cookie') or ''
        return any(p.strip().startswith('sess=') and p.strip()[5:] in SESS for p in c.split(';'))
    def out(self, code, body, extra=None):
        self.send_response(code); self.send_header('Content-Type', 'text/html'); self.send_header('Content-Length', str(len(body)))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path.startswith('/login'): return self.out(200, form())
        if not self.authed(): return self.out(302, b'', {'Location': '/login'})
        return self.out(200, HOME)
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); q = parse_qs(self.rfile.read(n).decode())
        if q.get('username', [''])[0] == USER and q.get('password', [''])[0] == PWD:
            t = secrets.token_hex(8); SESS.add(t)
            return self.out(302, b'', {'Location': '/', 'Set-Cookie': f'sess={t}; Path=/; HttpOnly'})
        return self.out(200, form('Wrong username or password'))
ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
