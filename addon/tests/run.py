"""Run headless addon checks with Lua 5.1 / LuaJIT, including a shared-library install."""
import argparse
import ctypes
import json
from pathlib import Path
import shutil
import subprocess


def run_with_library(path, source):
    lib = ctypes.CDLL(str(Path(path).resolve()))
    pointer = ctypes.c_void_p
    lib.luaL_newstate.restype = pointer
    lib.luaL_openlibs.argtypes = [pointer]
    lib.luaL_loadstring.argtypes = [pointer, ctypes.c_char_p]
    lib.lua_pcall.argtypes = [pointer, ctypes.c_int, ctypes.c_int, ctypes.c_int]
    lib.lua_tolstring.argtypes = [pointer, ctypes.c_int, ctypes.c_void_p]
    lib.lua_tolstring.restype = ctypes.c_char_p
    lib.lua_close.argtypes = [pointer]
    state = lib.luaL_newstate()
    try:
        lib.luaL_openlibs(state)
        if lib.luaL_loadstring(state, source.encode()) or lib.lua_pcall(state, 0, 0, 0):
            raise SystemExit(lib.lua_tolstring(state, -1, None).decode())
    finally:
        lib.lua_close(state)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lua", help="Lua executable path")
    parser.add_argument("--library", help="Lua 5.1 / LuaJIT shared library path")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    folder = root / "addon/GoblinBI"
    sources = [line.strip() for line in (folder / "GoblinBI.toc").read_text().splitlines()
               if line.strip().endswith(".lua")]
    cases = json.loads((root / "fixtures/economics.json").read_text())["cases"]
    lines = [f'assert(loadfile({json.dumps((folder / file).as_posix())}))' for file in sources]
    lines += ['local G = {}', f'local folder = {json.dumps(folder.as_posix() + "/")}']
    lines.append('assert(loadfile(folder .. "Economics.lua"))("GoblinBI", G)')
    for case in cases:
        args_in = ", ".join(str(case[f]) for f in ("outputQty", "salePrice", "feeBps", "materialCost"))
        lines.append(f'local result = assert(G.economics({args_in}))')
        for key in ("netRevenue", "profit", "breakEven"):
            label = json.dumps(f'{case["name"]} / {key}')
            lines.append(f'assert(result.{key} == {case[key]}, {label})')
    extra = json.dumps((root / "addon/tests/behavior.lua").as_posix())
    lines.append(f'assert(loadfile({extra}))(G, folder)')
    panel = json.dumps((root / "addon/tests/batch-panel.lua").as_posix())
    lines.append(f'assert(loadfile({panel}))(G, folder)')
    desktop = json.dumps((root / "addon/tests/desktop-market.lua").as_posix())
    lines.append(f'assert(loadfile({desktop}))(G, folder)')
    source = "\n".join(lines)
    if args.library:
        run_with_library(args.library, source)
    else:
        exe = args.lua or shutil.which("lua5.1") or shutil.which("luajit") or shutil.which("lua")
        if not exe:
            parser.error("Specify --lua or --library to select a Lua runtime.")
        subprocess.run([exe, "-"], input=source, text=True, check=True)
    print(f"{len(sources)} addon modules compile; {len(cases)} shared economic cases and Lua behavior checks passed.")


if __name__ == "__main__":
    main()
