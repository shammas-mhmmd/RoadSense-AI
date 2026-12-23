from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os, webbrowser

os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Local(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".mjs": "text/javascript",
    }

    def do_GET(self):
        # A seekable local response for the bundled video.
        if self.path != "/sample.webm":
            return super().do_GET()
        import re

        with open("sample.webm", "rb") as stream:
            size = os.fstat(stream.fileno()).st_size
            match = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            start, end = 0, size - 1
            if match:
                start = int(match[1])
                end = min(end, int(match[2] or end))
                if start > end:
                    return self.send_error(416)
            self.send_response(206 if match else 200)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Type", "video/webm")
            self.send_header("Content-Length", str(end - start + 1))
            if match:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            stream.seek(start)
            self.wfile.write(stream.read(end - start + 1))

    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
        )
        super().end_headers()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8765), Local) as server:
        url = "http://127.0.0.1:8765/"
        print(url, "Keep this window open. Ctrl+C to stop.")
        webbrowser.open(url)
        server.serve_forever()
