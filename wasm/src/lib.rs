// One router per Worker. All requests enter through the SDK's HTTP interface.
use bytes::Bytes;
use serde_json::{json, Value};
use smithy_server_runtime::MultiServiceRouter;
use std::{cell::RefCell, sync::Arc};

fn services() -> MultiServiceRouter {
    let engine = Arc::new(engine::InMemoryEngine::new());
    let mut router = MultiServiceRouter::new();
    router.set_request_authentication(false);
    router.register_service(sqs::EmulatedService::new(engine.clone()));
    router.register_service(sns::EmulatedService::new(engine.clone()));
    router.register_service(dynamodb::EmulatedService::new(engine.clone()));
    router.register_service(ec2::EmulatedService::new(engine));
    router
}

thread_local! {
    static ROUTER: MultiServiceRouter = services();
    static RUNTIME: tokio::runtime::Runtime =
        tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap();
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

// JS writes the UTF-8 request here. The response replaces it until the next call.
#[no_mangle]
pub extern "C" fn reserve(size: usize) -> *mut u8 {
    BUFFER.with_borrow_mut(|buf| {
        buf.resize(size, 0);
        buf.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn response_size() -> usize {
    BUFFER.with_borrow(Vec::len)
}

#[no_mangle]
pub extern "C" fn dispatch() -> *const u8 {
    let input: Value = BUFFER.with_borrow(|b| serde_json::from_slice(b).unwrap());
    let field = |key: &str| input[key].as_str().unwrap();
    let mut path = field("path").to_owned();
    if !field("queryString").is_empty() {
        path.push('?');
        path.push_str(field("queryString"));
    }
    let mut req = http::Request::builder().method(field("method")).uri(path);
    for (key, value) in input["headers"].as_object().unwrap() {
        req = req.header(key, value.as_str().unwrap());
    }
    let req = req
        .body(Bytes::copy_from_slice(field("body").as_bytes()))
        .unwrap();
    let res = RUNTIME.with(|rt| ROUTER.with(|router| rt.block_on(router.dispatch(req))));
    let headers: std::collections::BTreeMap<_, _> = res
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.as_str(), v.to_str().ok()?)))
        .collect();
    BUFFER.with_borrow_mut(|buf| {
        buf.clear();
        serde_json::to_writer(
            &mut *buf,
            &json!({
                "statusCode": res.status().as_u16(),
                "headers": headers,
                "body": String::from_utf8_lossy(res.body())
            }),
        )
        .unwrap();
        buf.as_ptr()
    })
}
