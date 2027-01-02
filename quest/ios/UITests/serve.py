# Serves public/ the way the site does, with no account behind it. For the UI test only.
import http.server, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public')
class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, p): p = p.split('?')[0]; return os.path.join(ROOT, 'quest/index.html' if p == '/' else p.lstrip('/'))
    def do_GET(self):
        if self.path.startswith('/api/quest/config'):
            b = b"window.__QUEST={url:'http://localhost:8787',key:'test',email:true,home:null};"
            self.send_response(200); self.send_header('Content-Type', 'text/javascript'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        super().do_GET()
http.server.ThreadingHTTPServer(('localhost', 8787), H).serve_forever()
