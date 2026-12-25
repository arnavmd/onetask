#!/usr/bin/env python3
# Turns on Electron's built-in hardening switches ("fuses") in an Electron
# program file: electron (Linux) or OneTask.exe (Windows). They are fixed bytes
# inside the file, so they can't be turned back on from outside OneTask.
#
#   python3 tools/electron-fuses.py <electron binary>          set them (only if needed)
#   python3 tools/electron-fuses.py <electron binary> --check  show them, change nothing
#   python3 tools/electron-fuses.py <electron binary> --undo   back to Electron's defaults
#   add --keep-run-as-node on Linux: the OneTask server service runs as plain Node
#   (ELECTRON_RUN_AS_NODE); there the switch adds little, as any user program can run Node anyway
#
# What OneTask sets:
#   RunAsNode off           ELECTRON_RUN_AS_NODE can't turn the app into a plain Node.js
#                           that runs any script (a trick malware uses with signed apps)
#   CookieEncryption on     app sign-in cookies (Teams, Outlook...) are encrypted on disk
#                           with the system keyring / Windows account, like Chrome does
#   NodeOptions off         NODE_OPTIONS can't inject code into OneTask
#   NodeCliInspect off      --inspect can't attach a debugger to OneTask's core
#   FileProtocolExtras off  file:// pages get no extra powers (OneTask loads none)
# The release build (tools/package.js) runs it on each Electron it ships.
import mmap, os, sys

SENTINEL = b'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
NAMES = ['RunAsNode', 'CookieEncryption', 'NodeOptions', 'NodeCliInspect', 'AsarIntegrity',
         'OnlyLoadAppFromAsar', 'BrowserV8Snapshot', 'FileProtocolExtras', 'WasmTrapHandlers']
WANT = {0: '0', 1: '1', 2: '0', 3: '0', 7: '0'}
DEFAULT = {0: '1', 1: '0', 2: '1', 3: '1', 7: '1'}

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 1:
        sys.exit(__doc__ or 'usage: electron-fuses.py <binary> [--check|--undo]')
    path = args[0]
    quiet = '--quiet' in sys.argv
    with open(path, 'rb') as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
        i = m.find(SENTINEL)
        if i < 0 or m.find(SENTINEL, i + 1) >= 0:
            sys.exit(f'{path}: fuse wire not found exactly once; not an Electron binary?')
        at = i + len(SENTINEL)
        version, count = m[at], m[at + 1]
        cur = m[at + 2:at + 2 + count].decode('ascii')
    if version != 1:
        sys.exit(f'{path}: unknown fuse version {version}; leaving it alone')
    show = lambda s: ', '.join(f"{NAMES[k] if k < len(NAMES) else k}={'on' if s[k] == '1' else 'off' if s[k] == '0' else s[k]}" for k in range(len(s)))
    if '--check' in sys.argv:
        print(show(cur))
        return
    target = DEFAULT if '--undo' in sys.argv else dict(WANT)
    if '--keep-run-as-node' in sys.argv and '--undo' not in sys.argv:
        target[0] = '1'
    new = list(cur)
    for k, v in target.items():
        if k < len(new) and new[k] in '01':
            new[k] = v
    new = ''.join(new)
    if new == cur:
        if not quiet: print(f'{path}: already set ({show(cur)})')
        return
    # Write a patched copy next to it, then swap it in, so a crash never leaves half a file.
    tmp = path + '.fuses.tmp'
    st = os.stat(path)
    with open(path, 'rb') as src, open(tmp, 'wb') as dst:
        while True:
            chunk = src.read(1 << 20)
            if not chunk:
                break
            dst.write(chunk)
    with open(tmp, 'r+b') as f:
        f.seek(at + 2)
        f.write(new.encode('ascii'))
    os.chmod(tmp, st.st_mode)
    os.replace(tmp, path)
    print(f'{path}: {show(new)}')

if __name__ == '__main__':
    main()
