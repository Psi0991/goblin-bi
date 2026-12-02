#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod addon;
mod addon_market;
mod history;
mod market;

fn main() {
    let market =
        market::Market::new().expect("Goblin BI could not initialize its market connection");
    let mut args = std::env::args_os().skip(1);
    if args.next().is_some_and(|flag| flag == "--import-blizzard") {
        let Some(path) = args.next() else {
            std::process::exit(2);
        };
        if let Err(err) = tauri::async_runtime::block_on(market.import_if_empty(&path)) {
            eprintln!("{}", err.message);
            std::process::exit(1);
        }
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(market)
        .manage(history::Downloads::default())
        .invoke_handler(tauri::generate_handler![
            addon::addon_files,
            addon::addon_read,
            addon_market::publish_addon_market,
            market::credential_status,
            market::save_credentials,
            market::market_document,
            market::demand_overview,
            history::history_record,
            history::history_read,
            history::history_backfill,
            history::economy::economy_read,
            history::economy::economy_item_prices,
        ])
        .run(tauri::generate_context!())
        .expect("Goblin BI could not start");
}
