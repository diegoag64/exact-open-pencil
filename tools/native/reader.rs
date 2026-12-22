// Read-only shadow. Rust sees the raw archive, including records outside the active page.
use open_pencil_fig::{Document, index::guid_string};

fn main() {
    for path in std::env::args().skip(1) {
        let data = std::fs::read(path).unwrap();
        let document = Document::open(&data).unwrap();
        let index = &document.index;
        let page = index.pages[0];
        let guid = |id: open_pencil_fig::index::RecordId| guid_string(index.records[id].guid);
        let children: Vec<_> = index.children(page).iter().copied().map(guid).collect();
        println!("{} {} {} {}", index.records.len(), index.pages.len(), guid(page), children.join(","));
    }
}
