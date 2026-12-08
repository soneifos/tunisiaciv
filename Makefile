.PHONY: setup fetch process build dev all test

setup:
	uv sync
	cd web && npm install

fetch:
	uv run python -m pipeline.run fetch

process:
	uv run python -m pipeline.run process

build:
	uv run python -m pipeline.run build

dev:
	cd web && npm run dev

test:
	uv run pytest -q

all: fetch process build
