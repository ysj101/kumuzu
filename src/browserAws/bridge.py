import json
from moto.moto_server.werkzeug_app import create_backend_app
from werkzeug.test import Client

# Python の HTTP サーバーやソケットは使わず、サービスごとの WSGI アプリを直接呼ぶ
clients = {}


def client_for(service):
    if service not in clients:
        clients[service] = Client(create_backend_app(service))
    return clients[service]


# EC2 は読み込みが重いうえ使う課題が限られるので、起動時には読み込まず最初の呼び出しで読み込む
for s in ("sqs", "sns", "dynamodb"):
    client_for(s)


def dispatch(service, request_json):
    req = json.loads(request_json)
    response = client_for(service).open(
        req["path"],
        method=req["method"],
        base_url="https://" + req["hostname"],
        query_string=req["queryString"],
        headers=req["headers"],
        data=req["body"].encode(),
    )
    return json.dumps({
        "statusCode": response.status_code,
        "headers": {k.lower(): v for k, v in response.headers},
        "body": response.get_data(as_text=True),
    })
