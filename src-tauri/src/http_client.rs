use reqwest::blocking::{Client, ClientBuilder};
use std::sync::OnceLock;

pub(crate) fn shared(
    cell: &'static OnceLock<Result<Client, String>>,
    build: impl FnOnce() -> ClientBuilder,
) -> Result<&'static Client, String> {
    cell.get_or_init(|| build().build().map_err(|error| error.to_string()))
        .as_ref()
        .map_err(Clone::clone)
}
