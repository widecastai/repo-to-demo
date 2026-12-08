#!/usr/bin/env python3
"""detect_stack.py: find the frontend apps, frameworks and test fixtures in one or more repos.

Usage: python3 scripts/detect_stack.py <repo> [<repo> ...] [--out stack.json]

Stdlib only. Reads manifests and folder names, never source contents in bulk, so it is fast on large repos.
The result tells phase 2 which references/stacks/*.md to load and tells tier A how to run each app.
"""
import argparse
import json
import os
import sys
from pathlib import Path

SKIP = {"node_modules", ".git", "dist", "build", ".next", ".nuxt", "out", "coverage", "vendor", "venv", ".venv",
        "__pycache__", "backup", "backups", ".repo-to-demo", "site-packages", ".cache", "tmp"}
MAX_DEPTH = 5

JS_FRAMEWORKS = [  # (dependency, stack id) checked in order; the first frontend match names the app's stack
    ("next", "nextjs"), ("nuxt", "nuxt"), ("@sveltejs/kit", "sveltekit"), ("@remix-run/react", "remix"),
    ("@angular/core", "angular"), ("astro", "astro"), ("vue", "vue"), ("svelte", "svelte"),
    ("solid-js", "solid"), ("react", "react"), ("preact", "preact"),
]
BUNDLERS = ["vite", "webpack", "parcel", "rollup", "esbuild", "turbo", "@rsbuild/core"]
TEST_TOOLS = ["@playwright/test", "playwright", "cypress", "msw", "miragejs", "json-server", "@storybook/react",
              "@storybook/vue3", "storybook", "vitest", "jest", "@testing-library/react", "puppeteer"]


def walk(root):
    root = Path(root)
    for dirpath, dirnames, filenames in os.walk(root):
        depth = len(Path(dirpath).relative_to(root).parts)
        dirnames[:] = [d for d in dirnames if d not in SKIP and not d.startswith(".") and depth < MAX_DEPTH]
        yield Path(dirpath), dirnames, filenames


def read_json(p):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def js_app(pkg_path):
    pkg = read_json(pkg_path) or {}
    deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
    stack = next((sid for dep, sid in JS_FRAMEWORKS if dep in deps), None)
    if not stack:
        return None
    d = pkg_path.parent
    lock = next((n for n, m in [("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("package-lock.json", "npm"),
                                ("bun.lockb", "bun")] if (d / n).exists()), None)
    manager = {"pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "package-lock.json": "npm", "bun.lockb": "bun"}.get(lock, "npm")
    scripts = pkg.get("scripts", {})
    app = {
        "path": str(d),
        "name": pkg.get("name") or d.name,
        "stack": stack,
        "versions": {k: deps[k] for k in [s for s, _ in JS_FRAMEWORKS] + BUNDLERS if k in deps},
        "bundler": next((b for b in BUNDLERS if b in deps), None),
        "package_manager": manager,
        "install": {"npm": "npm ci", "pnpm": "pnpm install --frozen-lockfile", "yarn": "yarn install --immutable",
                    "bun": "bun install --frozen-lockfile"}[manager] if lock else f"{manager} install",
        "dev": f"{manager} run dev" if "dev" in scripts else None,
        "build": f"{manager} run build" if "build" in scripts else None,
        "scripts": {k: v for k, v in scripts.items() if k in ("dev", "build", "start", "preview", "test", "e2e", "storybook")},
        "test_tools": [t for t in TEST_TOOLS if t in deps],
        "routes": route_hints(d, stack),
        "i18n": [str(p.relative_to(d)) for p in find_i18n(d)][:20],
        "fixtures": [str(p.relative_to(d)) for p in find_fixtures(d)][:20],
    }
    return app


def route_hints(d, stack):
    hints = []
    for rel in ["app", "src/app", "pages", "src/pages", "src/routes", "routes", "src/screens", "src/views", "views"]:
        if (d / rel).is_dir():
            hints.append(rel + "/")
    for rel in ["src/router.js", "src/router.ts", "src/router/index.js", "src/router/index.ts", "src/routes.js",
                "src/routes.tsx", "src/App.jsx", "src/App.tsx", "src/main.jsx", "src/main.tsx", "pages.json"]:
        if (d / rel).exists():
            hints.append(rel)
    return hints


def find_i18n(d):
    for dirpath, _, files in walk(d):
        name = dirpath.name.lower()
        if name in ("i18n", "locales", "locale", "lang", "translations", "messages"):
            for f in files:
                if f.endswith((".json", ".yml", ".yaml", ".po", ".ts", ".js")):
                    yield dirpath / f


def find_fixtures(d):
    """Existing test data is gold for tier A: recorded API answers, MSW handlers, e2e scenarios."""
    for dirpath, dirnames, files in walk(d):
        name = dirpath.name.lower()
        if name in ("fixtures", "mocks", "__mocks__", "scenarios", "mock", "stubs", "handlers"):
            yield dirpath
        for f in files:
            fl = f.lower()
            if fl in ("harness.mjs", "harness.js", "harness.ts", "handlers.ts", "handlers.js", "browser.ts", "server.ts") \
                    and ("mock" in str(dirpath).lower() or "test" in str(dirpath).lower()):
                yield dirpath / f


def python_web(root):
    out = []
    for dirpath, _, files in walk(root):
        reqs = [f for f in files if f in ("requirements.txt", "pyproject.toml", "Pipfile")]
        for r in reqs:
            try:
                txt = (dirpath / r).read_text(encoding="utf-8", errors="ignore").lower()
            except Exception:
                continue
            fw = next((f for f in ("django", "flask", "fastapi", "starlette", "tornado", "aiohttp") if f in txt), None)
            if fw:
                out.append({"path": str(dirpath), "stack": fw, "templates": templates_in(dirpath)})
    # no requirements file: look for a top-level Flask/Django import in a few big .py files
    if not out:
        for p in sorted(Path(root).glob("*.py"))[:200]:
            try:
                head = p.read_text(encoding="utf-8", errors="ignore")[:20000]
            except Exception:
                continue
            for fw, sig in (("flask", "from flask import"), ("django", "from django"), ("fastapi", "from fastapi import")):
                if sig in head:
                    out.append({"path": str(root), "stack": fw, "entry": p.name, "templates": templates_in(Path(root))})
                    break
            if out:
                break
    return out


def templates_in(d):
    return [str(p.relative_to(d)) for p in [d / "templates", d / "app/templates"] if p.is_dir()]


def other_stacks(root):
    marks = {"Gemfile": "rails", "composer.json": "laravel", "go.mod": "go", "Cargo.toml": "rust", "pubspec.yaml": "flutter",
             "build.gradle": "android", "Package.swift": "swift"}
    found = []
    for dirpath, _, files in walk(root):
        for f in files:
            if f in marks:
                found.append({"path": str(dirpath), "stack": marks[f]})
        if any(f.endswith(".xcodeproj") for f in files):
            found.append({"path": str(dirpath), "stack": "ios"})
    return found


def static_pages(root, limit=40):
    """Plain HTML pages (no framework): landing pages, legacy pages, server-rendered output."""
    pages = []
    for dirpath, _, files in walk(root):
        for f in files:
            if f.endswith(".html") and not f.startswith("_"):
                pages.append(str((dirpath / f).relative_to(root)))
    return sorted(pages)[:limit], len(pages)


def detect(repo):
    repo = Path(repo).resolve()
    apps = []
    for dirpath, _, files in walk(repo):
        if "package.json" in files:
            a = js_app(dirpath / "package.json")
            if a:
                apps.append(a)
    pages, n_pages = static_pages(repo)
    return {
        "repo": str(repo),
        "git": (repo / ".git").exists(),
        "frontend_apps": apps,
        "python_web": python_web(repo),
        "other": other_stacks(repo),
        "html_pages": {"count": n_pages, "sample": pages},
        "stack_files": sorted({a["stack"] for a in apps} | {p["stack"] for p in python_web(repo)}),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("repos", nargs="+")
    ap.add_argument("--out", help="write JSON here (default: print)")
    a = ap.parse_args()
    result = {"repos": [detect(r) for r in a.repos]}
    result["stack_files"] = sorted({s for r in result["repos"] for s in r["stack_files"]})
    text = json.dumps(result, indent=1, ensure_ascii=False)
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(text, encoding="utf-8")
        for r in result["repos"]:
            apps = ", ".join(f'{Path(x["path"]).name}({x["stack"]}{"+" + x["bundler"] if x["bundler"] else ""})' for x in r["frontend_apps"]) or "none"
            py = ", ".join(p["stack"] for p in r["python_web"]) or "none"
            print(f'{r["repo"]}: apps {apps}; python {py}; html pages {r["html_pages"]["count"]}')
        print("stacks:", ", ".join(result["stack_files"]) or "none", "->", a.out)
    else:
        print(text)


if __name__ == "__main__":
    sys.exit(main())
