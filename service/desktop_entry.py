import argparse
import multiprocessing

import uvicorn

from app.main import app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    uvicorn.run(app, host="127.0.0.1", port=args.port, loop="asyncio", http="h11", ws="none")


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
