# Fake "Microsoft-style" sign-in, for testing OneTask's auto sign-in steps
# (email page -> password page -> "Stay signed in?") without a real account.
# Test-only login, never a real one.
#
#   python3 test/fake-ms-login.py APP_PORT MS_PORT
#
# Test login: username "tester@example.test", password "fake-ms-pass-42".
# The app is http://127.0.0.1:APP_PORT/?v=VARIANT and sends you to the sign-in
# "site" on MS_PORT. Variants:
#   classic  ids like the classic Microsoft page; "Sign in" stays busy 3 s
#            before the page moves on (what made OneTask think it was rejected)
#   new      no classic ids on "Stay signed in?", only a heading and a Yes button
#   proofup  after the password: "More information required"
#   wrong    any password is rejected with an error message
import sys
from urllib.parse import parse_qs, urlparse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import threading

APP, MS = int(sys.argv[1]), int(sys.argv[2])
USER, PWD = 'tester@example.test', 'fake-ms-pass-42'
STATE = {'kmsi_dont_show': None}

def page(title, body):
    return f'<!doctype html><title>{title}</title><body style="font-family:sans-serif;margin:40px">{body}</body>'

def login_page(v, err=''):
    return page('Sign in to your account', f'''
<form id="f" method="post" action="/post?v={v}">
 <div id="loginHeader" role="heading">Sign in</div>
 <div id="uview"><input id="i0116" name="loginfmt" type="email"></div>
 <div id="pview" style="display:none"><input id="i0118" name="passwd" type="password"></div>
 <div id="passwordError" style="color:red">{err}</div>
 <input type="button" id="idSIButton9" value="Next">
 <span id="spin" style="display:none">Signing in…</span>
</form>
<script>
const b = document.getElementById('idSIButton9');
{"document.getElementById('uview').style.display='none';document.getElementById('pview').style.display='';document.getElementById('loginHeader').textContent='Enter password';b.value='Sign in';" if err else ""}
b.onclick = () => {{
  if (document.getElementById('pview').style.display === 'none') {{
    setTimeout(() => {{
      document.getElementById('uview').style.display = 'none';
      document.getElementById('pview').style.display = '';
      document.getElementById('loginHeader').textContent = 'Enter password';
      b.value = 'Sign in';
      history.pushState({{}}, '', '/login?v={v}&step=pwd');
    }}, 300);
  }} else {{
    // Busy for 1.5 s with the password still showing, then the real post.
    document.getElementById('spin').style.display = '';
    setTimeout(() => history.pushState({{}}, '', '/login?v={v}&step=pwd&busy=1'), 400);
    setTimeout(() => document.getElementById('f').submit(), 3000);
  }}
}};
</script>''')

def kmsi_page(v):
    if v == 'new':
        return page('Sign in to your account', '''
<form method="post" action="/kmsi?v=new"><h1>Stay signed in?</h1>
<p>Do this to reduce the number of times you are asked to sign in.</p>
<label><input type="checkbox" name="DontShow"> Don't show this again</label>
<button type="button" onclick="history.back()">No</button>
<button type="submit" data-testid="primaryButton">Yes</button></form>''')
    return page('Sign in to your account', f'''
<form method="post" action="/kmsi?v={v}"><div id="loginHeader" role="heading">Stay signed in?</div>
<div id="KmsiDescription">Do this to reduce the number of times you are asked to sign in.</div>
<label><input type="checkbox" id="KmsiCheckboxField" name="DontShowAgain"> Don't show this again</label>
<input type="button" id="idBtn_Back" value="No"><input type="submit" id="idSIButton9" value="Yes"></form>''')

class Ms(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, html='', loc=None):
        self.send_response(code)
        if loc: self.send_header('Location', loc)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(html.encode())
    def do_GET(self):
        q = parse_qs(urlparse(self.path).query)
        self.send(200, login_page(q.get('v', ['classic'])[0]))
    def do_POST(self):
        u = urlparse(self.path); q = parse_qs(u.query); v = q.get('v', ['classic'])[0]
        n = int(self.headers.get('Content-Length') or 0)
        f = parse_qs(self.rfile.read(n).decode())
        if u.path == '/post':
            ok = f.get('loginfmt', [''])[0] == USER and f.get('passwd', [''])[0] == PWD and v != 'wrong'
            if not ok: return self.send(200, login_page(v, 'Your account or password is incorrect.'))
            if v == 'proofup':
                return self.send(200, page('Sign in to your account', '<div id="loginHeader" role="heading">More information required</div><p>Your organization needs more information to keep your account secure.</p><input type="submit" id="idSIButton9" value="Next">'))
            return self.send(200, kmsi_page(v))
        if u.path == '/kmsi':
            STATE['kmsi_dont_show'] = bool(f.get('DontShowAgain') or f.get('DontShow'))
            return self.send(302, loc=f'http://127.0.0.1:{APP}/signed')

class App(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urlparse(self.path)
        if u.path == '/signed':
            self.send_response(302); self.send_header('Set-Cookie', 'signed=1; Path=/'); self.send_header('Location', '/'); self.end_headers(); return
        if u.path == '/state':
            self.send_response(200); self.send_header('Content-Type', 'text/plain'); self.end_headers()
            self.wfile.write(repr(STATE).encode()); return
        if 'signed=1' in (self.headers.get('Cookie') or ''):
            self.send_response(200); self.send_header('Content-Type', 'text/html'); self.end_headers()
            self.wfile.write(page('Inbox', '<h1>Fake mail inbox</h1>').encode()); return
        v = parse_qs(u.query).get('v', ['classic'])[0]
        self.send_response(302); self.send_header('Location', f'http://127.0.0.1:{MS}/login?v={v}'); self.end_headers()

threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', MS), Ms).serve_forever, daemon=True).start()
ThreadingHTTPServer(('127.0.0.1', APP), App).serve_forever()
