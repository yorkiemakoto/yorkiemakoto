"""Build the MoonBit browser entry without changing the caller's working directory."""
import json
import os
from pathlib import Path
import shutil
import subprocess

WEB = Path(__file__).resolve().parents[1] / "web"
BUNDLE = WEB / "_build/js/release/build/src/src.js"
DIST = WEB / "dist"
PUBLIC = ("index.html", "mark.svg", "style.css", "portrait.bin", "PORTRAIT-LICENSE.txt")
BROWSER = ("boot.mjs", "audio.mjs", "dom.mjs", "renderer.mjs", "gpu.mjs", "canvas.mjs")


def shaders():
    """Resolve shared GLSL locally without a separate browser request per shader."""
    directory = WEB / "shaders"
    interaction = (directory / "interaction.glsl").read_text(encoding="utf-8")
    parts = []
    for name, filename in (("portraitVertex", "portrait.vert"),
                           ("currentVertex", "current.vert"),
                           ("particleFragment", "particle.frag")):
        source = (directory / filename).read_text(encoding="utf-8")
        source = source.replace('#include "interaction.glsl"', interaction)
        parts.append(f"export const {name} = {json.dumps(source)};")
    return ("\n".join(parts) + "\n").encode()


def moon():
    home = Path(os.environ.get("MOON_HOME", Path.home() / ".moon"))
    return shutil.which("moon") or shutil.which("moon", path=str(home / "bin"))


def build():
    compiler = moon()
    if not compiler:
        raise SystemExit("MoonBit SDK 未安装，请安装 moon 或设置 MOON_HOME，再启动服务。")
    subprocess.run([compiler, "build", "--target", "js", "--release"],
                   cwd=WEB, check=True, stdout=subprocess.DEVNULL)
    if not BUNDLE.is_file():
        raise SystemExit("MoonBit 未生成预期文件，请检查工具链版本。")

    DIST.mkdir(exist_ok=True)
    # Only publish known assets, even when a developer keeps local files nearby.
    outputs = {"echo.mjs": BUNDLE.read_bytes(), "shaders.mjs": shaders()}
    outputs.update({name: (WEB / "public" / name).read_bytes() for name in PUBLIC})
    outputs.update({name: (WEB / "browser" / name).read_bytes() for name in BROWSER})
    for name, data in outputs.items():
        dest = DIST / name
        if not dest.is_file() or dest.read_bytes() != data:
            tmp = dest.with_suffix(f".{os.getpid()}.tmp")
            tmp.write_bytes(data)
            tmp.replace(dest)
    return {name: DIST / name for name in outputs}


if __name__ == "__main__":
    build()
