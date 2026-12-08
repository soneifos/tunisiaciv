.PHONY: setup fetch process build dev all test qa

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

qa:
	uv run python -m pipeline.qa

all: fetch process build qa
