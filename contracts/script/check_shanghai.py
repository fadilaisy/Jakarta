#!/usr/bin/env python3
"""Fail if compiled runtime bytecode uses opcodes Aevum (Shanghai) lacks."""
import json, sys
BAD = {0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY", 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE"}
path = sys.argv[1] if len(sys.argv) > 1 else "out/AirdropVault.sol/AirdropVault.json"
code = bytes.fromhex(json.load(open(path))["deployedBytecode"]["object"][2:])
code = code[: len(code) - 2 - int.from_bytes(code[-2:], "big")]  # drop CBOR metadata
i, found = 0, []
while i < len(code):
    op = code[i]
    if op in BAD:
        found.append((i, BAD[op]))
    i += 1 + (op - 0x5f if 0x60 <= op <= 0x7f else 0)
print(f"{path}: {len(code)} bytes, Cancun opcodes: {found or 'none'}")
sys.exit(1 if found else 0)
