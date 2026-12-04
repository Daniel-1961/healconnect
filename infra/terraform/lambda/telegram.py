# Forwards CloudWatch alarm notifications (via SNS) to a Telegram group. Alarm text only, never user data.
import json, os, urllib.request

def handler(event, _context):
    token, chat = os.environ["TELEGRAM_BOT_TOKEN"], os.environ["TELEGRAM_CHAT_ID"]
    for record in event.get("Records", []):
        msg = json.loads(record["Sns"]["Message"])
        text = f"🔔 {msg.get('AlarmName')}: {msg.get('NewStateValue')}\n{msg.get('NewStateReason', '')[:500]}"
        body = json.dumps({"chat_id": chat, "text": text}).encode()
        req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=body, headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=10)
    return {"ok": True}
