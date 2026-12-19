"""Package the Linux tools for the Vercel Python function during the build."""
import gzip
import hashlib
import io
import re
import shutil
import subprocess
import urllib.request
import zipfile


def pack(stream, name):
    with gzip.open(f"api/{name}.gz", "wb", compresslevel=5) as out:
        shutil.copyfileobj(stream, out)


node = subprocess.check_output(["node", "-p", "process.execPath"], text=True).strip()
with open(node, "rb") as executable:
    pack(executable, "node")
libs = subprocess.check_output(["ldd", node], text=True)
atomic = re.search(r"libatomic\.so\.1 => (\S+)", libs)
if atomic:
    with open(atomic.group(1), "rb") as library:
        pack(library, "libatomic.so.1")

url = ("https://files.pythonhosted.org/packages/5d/14/"
       "3b70aad546d18016d41ab45f41046ea0ab857a9b353fdf12f3f07a7a6f15/"
       "imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_x86_64.whl")
with urllib.request.urlopen(url, timeout=60) as response:
    wheel = response.read()
if hashlib.sha256(wheel).hexdigest() != "4749aa8d7c46c0c194373e97d0dba0b8cee66cd1c4fcea84a91ac37d46f79dc1":
    raise ValueError("FFmpeg wheel checksum mismatch")
with zipfile.ZipFile(io.BytesIO(wheel)) as archive:
    binary, = [name for name in archive.namelist() if name.startswith("imageio_ffmpeg/binaries/ffmpeg-")]
    with archive.open(binary) as executable:
        pack(executable, "ffmpeg")
