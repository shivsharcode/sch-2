"""Isolated web synchronization; legacy CLI remains unchanged."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
import hashlib
from authentication import BASE_URL, LOGIN_URL, DASHBOARD_URL_PART, fetch_monthwise_html
from fetch_month import extract_student_id
from schedule_parser import parse_monthwise_html
from calendar_sync import build_google_event, stable_identity, CALENDAR_NAME

TZ = ZoneInfo('Asia/Kolkata')
def months(today=None):
    first = (today or datetime.now(TZ).date()).replace(day=1)
    return [(first-timedelta(days=1)).replace(day=1), first, (first+timedelta(days=32)).replace(day=1)]

def extract(email, password):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            page = browser.new_context().new_page()
            page.goto(LOGIN_URL, wait_until='domcontentloaded')
            page.locator('#Email').fill(email)
            page.locator('#Password').fill(password)
            page.locator('#loginForm input[type="submit"]').click()
            page.wait_for_url(f'**{DASHBOARD_URL_PART}**', timeout=45000)
            page.goto(f'{BASE_URL}/Home/MyCalendar', wait_until='domcontentloaded')
            sid = extract_student_id(page.content())
            events = []
            for month in months():
                html = fetch_monthwise_html(page, month.isoformat(), student_id=str(sid))
                events.extend(e.to_dict() for e in parse_monthwise_html(html, month))
            return sid, events
        finally:
            browser.close()

def reconcile(service, calendar, sid, events):
    """Only manage events owned by this app and scheduler identity."""
    owner = hashlib.sha256(str(sid).encode()).hexdigest()
    desired = {}
    for event in events:
        key = stable_identity(event)
        if event['status'] == 'CANCELLED':
            continue
        payload = build_google_event(event)
        payload['extendedProperties']['private']['iimWebOwner'] = owner
        if key in desired and desired[key] != payload:
            raise ValueError('Ambiguous source identity; synchronization stopped')
        desired[key] = payload
    api = service.events()
    remote = {}; token = None
    while True:
        result = api.list(calendarId=calendar, privateExtendedProperty=f'iimWebOwner={owner}', showDeleted=False, pageToken=token).execute()
        for event in result.get('items', []):
            key = event.get('extendedProperties', {}).get('private', {}).get('iimSourceKey')
            if key: remote.setdefault(key, []).append(event)
        token = result.get('nextPageToken')
        if not token: break
    counts = dict(create=0, update=0, delete=0, unchanged=0)
    for key, payload in desired.items():
        existing = remote.pop(key, [])
        if existing:
            old = existing[0]
            def equivalent():
                for field in ('summary','description'):
                    if old.get(field) != payload[field]: return False
                return all(datetime.fromisoformat(old[t]['dateTime']) == datetime.fromisoformat(payload[t]['dateTime']) for t in ('start','end'))
            if equivalent(): counts['unchanged'] += 1
            else:
                api.update(calendarId=calendar,eventId=old['id'],body=payload).execute(); counts['update'] += 1
            for duplicate in existing[1:]:
                api.delete(calendarId=calendar,eventId=duplicate['id']).execute(); counts['delete'] += 1
        else:
            api.insert(calendarId=calendar,body=payload).execute(); counts['create'] += 1
    # Explicit cancellations only; missing records may reflect incomplete portal data.
    cancelled = {stable_identity(e) for e in events if e['status']=='CANCELLED'} - desired.keys()
    for key in cancelled:
        for old in remote.get(key, []):
            api.delete(calendarId=calendar,eventId=old['id']).execute(); counts['delete'] += 1
    return counts
