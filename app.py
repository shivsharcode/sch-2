import os, sqlite3, json, secrets, threading
from pathlib import Path
from datetime import datetime
from contextlib import contextmanager
from dotenv import load_dotenv
from flask import Flask, request, session, redirect, url_for, render_template, abort, jsonify
from cryptography.fernet import Fernet
from web_sync import extract, reconcile, months, TZ
from calendar_sync import SCOPES
load_dotenv()
app = Flask(__name__)
app.secret_key = os.environ['APP_SECRET']
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax', SESSION_COOKIE_SECURE=os.getenv('COOKIE_SECURE','1')=='1', MAX_CONTENT_LENGTH=16384)
box = Fernet(os.environ['ENCRYPTION_KEY'].encode())
root = Path(os.getenv('APP_DATA','private_data')); root.mkdir(parents=True,exist_ok=True)
redirect_uri = os.environ['GOOGLE_REDIRECT_URI']
lock = threading.Lock()
@contextmanager
def db():
    conn=sqlite3.connect(root/'accounts.sqlite3',timeout=30); conn.row_factory=sqlite3.Row
    try:
        conn.execute('CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT, password TEXT, sid INTEGER, token TEXT, calendar TEXT, status TEXT, last_sync TEXT, counts TEXT)')
        yield conn; conn.commit()
    finally: conn.close()
def enc(value): return box.encrypt(value.encode()).decode()
def dec(value): return box.decrypt(value.encode()).decode()
def account(uid):
    with db() as c: return c.execute('SELECT * FROM accounts WHERE id=?',(uid,)).fetchone()
def update(uid, **fields):
    with db() as c: c.execute('UPDATE accounts SET '+','.join(k+'=?' for k in fields)+' WHERE id=?',(*fields.values(),uid))
def csrf():
    if not session.get('csrf'): session['csrf']=secrets.token_urlsafe(32)
    return session['csrf']
app.jinja_env.globals['csrf']=csrf
@app.before_request
def protect():
    if request.method=='POST' and not secrets.compare_digest(session.get('csrf','missing'),request.form.get('csrf','')): abort(403)
@app.after_request
def headers(response):
    if not request.path.startswith('/static/'): response.headers['Cache-Control']='no-store'
    response.headers['Referrer-Policy']='no-referrer'; response.headers['X-Content-Type-Options']='nosniff'; response.headers['X-Frame-Options']='DENY'
    return response
@app.get('/')
def home():
    row=account(session.get('uid',''))
    return render_template('index.html', row=row, months=[m.strftime('%B %Y') for m in months()], counts=json.loads(row['counts'] or '{}') if row else {}, error=session.pop('error',None))
@app.post('/login')
def login():
    if session.get('uid') and account(session['uid']): return redirect('/')
    email=request.form['email'].strip(); password=request.form['password']
    if not email or not password or request.form.get('consent')!='yes': abort(400)
    if not lock.acquire(blocking=False): session['error']='Server busy; try again shortly.'; return redirect('/')
    try:
        sid,_=extract(email,password)
        uid=secrets.token_urlsafe(32)
        with db() as c: c.execute('INSERT INTO accounts(id,email,password,sid,status) VALUES(?,?,?,?,?)',(uid,enc(email),enc(password),sid,'Connect Google Calendar'))
        session.clear(); session['uid']=uid
    except Exception: session['error']='Scheduler login or extraction failed. Check credentials or portal availability. Verification challenges require manual access.'
    finally: lock.release()
    return redirect('/')
def flow(state=None):
    from google_auth_oauthlib.flow import Flow
    f=Flow.from_client_secrets_file(os.environ['GOOGLE_WEB_CLIENT_FILE'],scopes=SCOPES,state=state,autogenerate_code_verifier=True)
    f.redirect_uri=redirect_uri
    return f
@app.post('/connect')
def connect():
    row=account(session.get('uid',''))
    if not row: abort(403)
    if row['token']: return redirect('/')
    f=flow(); url,state=f.authorization_url(access_type='offline',prompt='consent')
    session['oauth_state']=state; session['verifier']=f.code_verifier
    return redirect(url)
@app.get('/oauth/callback')
def callback():
    uid=session.get('uid',''); state=session.pop('oauth_state',None); verifier=session.pop('verifier',None)
    if not account(uid) or not state or not secrets.compare_digest(state,request.args.get('state','')): abort(403)
    try:
        f=flow(state); f.code_verifier=verifier
        f.fetch_token(code=request.args['code'])
        if not f.credentials.refresh_token: raise ValueError('No refresh token')
        update(uid,token=enc(f.credentials.to_json()),status='Queued')
        launch(uid)
    except Exception: session['error']='Google authorization failed. Try connecting again.'
    return redirect('/')
def run_sync(uid):
    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    from googleapiclient.discovery import build
    with lock:
        row=account(uid)
        if not row or not row['token']: return
        update(uid,status='Synchronizing')
        try:
            sid,events=extract(dec(row['email']),dec(row['password']))
            if sid!=row['sid']: raise ValueError('Scheduler identity changed')
            creds=Credentials.from_authorized_user_info(json.loads(dec(row['token'])),SCOPES)
            if not creds.valid: creds.refresh(Request())
            update(uid,token=enc(creds.to_json()))
            service=build('calendar','v3',credentials=creds,cache_discovery=False)
            calendar=row['calendar']
            if not calendar:
                calendar=service.calendars().insert(body={'summary':'IIM Amritsar – Academic Schedule (Web)','timeZone':'Asia/Kolkata'}).execute()['id']
                update(uid,calendar=calendar)
            counts=reconcile(service,calendar,sid,events)
            update(uid,status='Synced',last_sync=datetime.now(TZ).isoformat(timespec='minutes'),counts=json.dumps(counts))
        except Exception: update(uid,status='Sync failed — retry or reconnect account')
def launch(uid):
    update(uid,status='Queued'); threading.Thread(target=run_sync,args=(uid,),daemon=True).start()
@app.post('/sync')
def sync():
    uid=session.get('uid',''); row=account(uid)
    if not row or not row['token']: abort(403)
    if row['status'] not in ('Queued','Synchronizing'): launch(uid)
    return redirect('/')
@app.post('/disconnect')
def disconnect():
    with lock:
        with db() as c: c.execute('DELETE FROM accounts WHERE id=?',(session.get('uid',''),))
    session.clear(); return redirect('/')
def daily():
    with db() as c: ids=[r[0] for r in c.execute('SELECT id FROM accounts WHERE token IS NOT NULL')]
    for uid in ids: run_sync(uid)
def start_jobs():
    from apscheduler.schedulers.background import BackgroundScheduler
    scheduler=BackgroundScheduler(timezone=TZ)
    scheduler.add_job(daily,'cron',hour=5,minute=0,max_instances=1,coalesce=True,misfire_grace_time=3600)
    scheduler.start(); return scheduler
@app.get('/sw.js')
def sw():
    return app.send_static_file('sw.js')

if __name__=='__main__':
    jobs=start_jobs(); app.run(host='0.0.0.0',port=int(os.getenv('PORT','8000')),debug=False,use_reloader=False)
