from datetime import date
from web_sync import months, reconcile
from unittest.mock import Mock

def test_year_boundary():
    assert months(date(2027,1,15)) == [date(2026,12,1),date(2027,1,1),date(2027,2,1)]

def test_create(lecture_event):
    service=Mock(); api=service.events.return_value
    api.list.return_value.execute.return_value={'items':[]}
    assert reconcile(service,'calendar',123,[lecture_event])['create']==1
    api.insert.assert_called_once()

def test_cancel(lecture_event):
    from calendar_sync import stable_identity
    service=Mock(); api=service.events.return_value
    api.list.return_value.execute.return_value={'items':[{'id':'event','extendedProperties':{'private':{'iimSourceKey':stable_identity(lecture_event)}}}]}
    lecture_event['status']='CANCELLED'
    assert reconcile(service,'calendar',123,[lecture_event])['delete']==1
    api.delete.assert_called_once_with(calendarId='calendar',eventId='event')
