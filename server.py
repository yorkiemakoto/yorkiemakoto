"""Start Echo with the current MoonBit browser client."""
from backend.server import main
from tools.build_web import build


if __name__ == "__main__":
    main(build())
