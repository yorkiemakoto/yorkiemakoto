PYTHON ?= python3
MOON ?= $(or $(shell command -v moon),$(or $(MOON_HOME),$(HOME)/.moon)/bin/moon)

.PHONY: run web test fmt

run:
	$(PYTHON) server.py

web:
	$(PYTHON) -m tools.build_web

test: web
	cd web && "$(MOON)" test --target js
	node --test web/tests/*.test.mjs
	$(PYTHON) -m unittest -v

fmt:
	cd web && "$(MOON)" fmt

.PHONY: worker test-worker deploy publish-profile
worker:
	$(PYTHON) -m tools.cloud build

test-worker: worker
	cd worker && "$(MOON)" test --target js
	node --test worker/tests/*.test.mjs

deploy: test-worker
	$(PYTHON) -m tools.cloud deploy

publish-profile:
	$(PYTHON) -m tools.cloud publish-profile
