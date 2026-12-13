import json
from moto.moto_server.werkzeug_app import create_backend_app
from werkzeug.test import Client

clients = {s: Client(create_backend_app(s)) for s in ("sqs", "sns", "dynamodb")}


def dispatch(service, request):
    req = json.loads(request)
    response = clients[service].open(
        req["path"], method=req["method"],
        base_url="https://" + req["hostname"],
        headers=req["headers"], data=req["body"].encode()
    )
    return json.dumps({
        "statusCode": response.status_code,
        "headers": {k.lower(): v for k, v in response.headers},
        "body": response.get_data(as_text=True)
    })
