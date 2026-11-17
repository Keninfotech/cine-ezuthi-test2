#!/usr/bin/env python3
"""
Cine Ezhuthu - Regional Transliteration & Spelling Suggestion Server
Provides online spelling suggestions for Malayalam, Tamil, Telugu, Kannada, Hindi, and Odia.

Endpoint:
  GET /suggest?lang=<ml|ta|te|kn|hi|or>&word=<ascii letters>
  Returns: JSON array of up to 5 candidates, best first.
"""

import json
import re
import sys
import urllib.parse
from http.server import HTTPServer, BaseHTTPRequestHandler

# Curated suggestions dictionary for popular cinema names, loanwords, and frequent variations
DICTIONARY = {
    'ta': {
        'dheena': ['தீனா', 'தின', 'தீன'],
        'kamal': ['கமல்', 'கமால்'],
        'rajini': ['ரஜினி', 'ரஜினிகாந்த்'],
        'vijay': ['விஜய்', 'விஜய'],
        'surya': ['சூர்யா', 'சூரியா', 'சூரியன்'],
        'ajith': ['அஜித்', 'அஜீத்'],
        'vikram': ['விக்ரம்', 'விக்ரமன்'],
        'sridevi': ['ஸ்ரீதேவி', 'ஸ்ரீதேவி'],
        'srividhya': ['ஸ்ரீவித்யா', 'ஸ்ரீவித்யா'],
        'dhanush': ['தனுஷ்', 'தனுஸ்'],
        'anirudh': ['அனிருத்', 'அனிருதா'],
        'mani': ['மணி', 'மானி'],
        'ratnam': ['ரத்னம்', 'ரத்தினம்'],
        'shankar': ['சங்கர்', 'ஷங்கர்'],
        'arjun': ['அர்ஜுன்', 'அர்ஜுனா'],
        'sivaji': ['சிவாஜி', 'சிவாஜி'],
        'mgr': ['எம்ஜிஆர்'],
        'cinema': ['சினிமா', 'சினிமாவ'],
        'director': ['இயக்குநர்', 'டைரக்டர்'],
        'hero': ['ஹீரோ'],
        'dialogue': ['வசனம்', 'டயலாக்'],
    },
    'ml': {
        'mohanlal': ['മോഹൻലാൽ', 'മോഹൻലാല്'],
        'mammootty': ['മമ്മൂട്ടി'],
        'dulquer': ['ദുൽഖർ', 'ദുൽഖർ സൽമാൻ'],
        'fahadh': ['ഫഹദ്', 'ഫഹദ് ഫാസിൽ'],
        'nivin': ['നിവിൻ', 'നിവിൻ പോളി'],
        'tovino': ['ടോവിനോ', 'ടൊവിനോ'],
        'prithviraj': ['പൃഥ്വിരാജ്'],
        'padmarajan': ['പത്മരാജൻ'],
        'mt': ['എം.ടി.'],
        'cinema': ['സിനിമ'],
        'director': ['സംവിധായകൻ', 'ഡയറക്ടർ'],
        'mazha': ['മഴ'],
        'kaalam': ['കാലം'],
        'mazhakkaalam': ['മഴക്കാലം'],
        'ramu': ['രാമു', 'രാമൂ'],
        'lakshmi': ['ലക്ഷ്മി', 'ലക്ഷ്മീ'],
    },
    'te': {
        'chiranjeevi': ['చిరంజీవి'],
        'balakrishna': ['బాలకృష్ణ'],
        'nagarjuna': ['నాగార్జున'],
        'venkatesh': ['వెంకటేష్'],
        'prabhas': ['ప్రభాస్', 'ప్రభాష్'],
        'mahesh': ['మహేష్', 'మహేశ్'],
        'ntr': ['ఎన్టీఆర్'],
        'allu': ['అల్లు'],
        'arjun': ['అర్జున్', 'అర్జునుడు'],
        'pawan': ['పవన్', 'పవన్ కళ్యాణ్'],
        'kalyan': ['కళ్యాణ్', 'కల్యాణ్'],
        'krishna': ['కృష్ణ', 'కృష్ణా'],
        'cinema': ['సినిమా'],
        'manchi': ['మంచి'],
    },
    'kn': {
        'rajkumar': ['ರಾಜ್‌ಕುಮಾರ್', 'ರಾಜಕುಮಾರ್'],
        'vishnuvardhan': ['ವಿಷ್ಣುವರ್ಧನ್'],
        'shivarajkumar': ['ಶಿವರಾಜ್‌ಕುಮಾರ್'],
        'puneeth': ['ಪುನೀತ್', 'ಪುನೀತ್ ರಾಜ್‌ಕುಮಾರ್'],
        'yash': ['ಯಶ್'],
        'sudeep': ['ಸುದೀಪ್', 'ಸುದೀಪ'],
        'darshan': ['ದರ್ಶನ್'],
        'rishab': ['ರಿಷಬ್', 'ರಿಷಭ್'],
        'shetty': ['ಶೆಟ್ಟಿ'],
        'rakshit': ['ರಕ್ಷಿತ್'],
        'manjula': ['ಮಂಜುಲ', 'ಮಂಜುಳ'],
        'krishna': ['ಕೃಷ್ಣ', 'ಕೃಷ್ಣಾ'],
        'bengaluru': ['ಬೆಂಗಳೂರು'],
        'kannada': ['ಕನ್ನಡ'],
    },
    'hi': {
        'amitabh': ['अमिताभ', 'अमिताभ बच्चन'],
        'shahrukh': ['शाहरुख़', 'शाहरुख'],
        'salman': ['सलमान'],
        'aamir': ['आमिर'],
        'dharma': ['धर्म', 'धर्मा'],
        'krishna': ['कृष्ण', 'कृष्णा'],
        'deepak': ['दीपक', 'दिपक'],
        'dinesh': ['दिनेश'],
        'tarun': ['तरुण'],
        'tanvi': ['तन्वी', 'तन्वि'],
        'divya': ['दिव्या'],
        'sharma': ['शर्मा'],
        'singh': ['सिंह'],
        'kumar': ['कुमार'],
    },
    'or': {
        'anubhav': ['ଅନୁଭବ'],
        'babushan': ['ବାବୁଶାନ'],
        'siddhant': ['ସିଦ୍ଧାନ୍ତ'],
        'sabyasachi': ['ସବ୍ୟସାଚୀ'],
        'dharma': ['ଧର୍ମ', 'ଧର୍ମ୍ମ'],
        'bhaagya': ['ଭାଗ୍ୟ'],
        'odia': ['ଓଡ଼ିଆ'],
        'bhubaneswar': ['ଭୁବନେଶ୍ୱର'],
        'cuttack': ['କଟକ'],
    },
}

# Phonetic mapping engine for dynamic variations
def generate_candidates(word: str, lang: str):
    w = word.lower()
    results = []

    # 1. Exact dictionary match
    if lang in DICTIONARY and w in DICTIONARY[lang]:
        results.extend(DICTIONARY[lang][w])

    # 2. Add common variations if not already covered
    # E.g. long 'aa' / 'ee' / 'oo' alternate spellings
    if w.endswith('a') and lang in ('ta', 'te', 'kn', 'hi'):
        doubled = w + 'a'
        if lang in DICTIONARY and doubled in DICTIONARY[lang]:
            for cand in DICTIONARY[lang][doubled]:
                if cand not in results:
                    results.append(cand)

    return results[:5]


class XlitHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Clean terminal logging
        sys.stderr.write(f"[XLIT Server] {self.address_string()} - {format % args}\n")

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == '/status' or parsed.path == '/':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({'status': 'ok', 'service': 'cine-ezhuthu-xlit'}).encode('utf-8'))
            return

        if parsed.path == '/suggest':
            params = urllib.parse.parse_qs(parsed.query)
            lang = params.get('lang', [''])[0].strip().lower()
            word = params.get('word', [''])[0].strip()

            valid_langs = {'ml', 'ta', 'te', 'kn', 'hi', 'or'}
            if lang not in valid_langs or not re.match(r'^[a-zA-Z]{1,40}$', word):
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(b'[]')
                return

            candidates = generate_candidates(word, lang)

            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps(candidates).encode('utf-8'))
            return

        if parsed.path == '/translate':
            params = urllib.parse.parse_qs(parsed.query)
            sl = params.get('sl', ['auto'])[0].strip().lower()
            tl = params.get('tl', ['en'])[0].strip().lower()
            q = params.get('q', [''])[0].strip()

            if not q:
                self.send_response(400)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({'error': 'Missing q parameter'}).encode('utf-8'))
                return

            try:
                import urllib.request
                gtx_url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl={sl}&tl={tl}&dt=t&q={urllib.parse.quote(q)}"
                req = urllib.request.Request(gtx_url, headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(req, timeout=5) as resp:
                    raw = resp.read().decode('utf-8')
                    gtx_data = json.loads(raw)
                    translated = "".join(chunk[0] for chunk in gtx_data[0] if chunk and chunk[0])
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.send_header('Access-Control-Allow-Origin', '*')
                    self.end_headers()
                    self.wfile.write(json.dumps({'translated': translated, 'sl': sl, 'tl': tl}).encode('utf-8'))
                    return
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({'error': str(e)}).encode('utf-8'))
                return

        self.send_response(404)
        self.end_headers()


def run_server(port=8000, host='127.0.0.1'):
    server_address = (host, port)
    httpd = HTTPServer(server_address, XlitHandler)
    print(f"✨ Cine Ezhuthu Transliteration Server running at http://{host}:{port}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        httpd.server_close()


if __name__ == '__main__':
    port = 8000
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        port = int(sys.argv[1])
    run_server(port=port)
