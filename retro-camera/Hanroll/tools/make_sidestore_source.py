#!/usr/bin/env python3
"""GitHub 릴리스(태그 hanroll-v*)로 SideStore/AltStore 소스 JSON을 만든다.

SideStore에 이 소스를 추가하면 새 릴리스가 올라올 때 앱 안에서 '업데이트'로 설치할 수 있다.
pages.yml 이 배포할 때마다 실행해 /hanroll/source.json 으로 올린다.

  python3 make_sidestore_source.py --repo OWNER/NAME --plist App/Info.plist --out source.json
  python3 make_sidestore_source.py --releases-json releases.json ...   # 네트워크 없이(테스트용)

빌드 번호는 릴리스 노트의 <!-- hanroll-build: N --> 주석에서 읽는다(없으면 생략).
"""
import argparse
import json
import os
import plistlib
import re
import sys
import urllib.request

TAG_PREFIX = "hanroll-v"
ASSET_NAME = "Hanroll.ipa"
BUNDLE_ID = "com.example.hanroll.app"
SITE = "https://sc4ndal.github.io/public_home_project/hanroll"
BUILD_RE = re.compile(r"<!--\s*hanroll-build:\s*(\d+)\s*-->")
PRIVACY_KEYS = ("NSCameraUsageDescription", "NSPhotoLibraryAddUsageDescription")


def fetch_releases(repo):
    releases, page = [], 1
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "hanroll-source"}
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    while True:
        url = f"https://api.github.com/repos/{repo}/releases?per_page=100&page={page}"
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
            batch = json.load(r)
        releases += batch
        if len(batch) < 100:
            return releases
        page += 1


def version_key(v):
    return tuple(int(p) if p.isdigit() else 0 for p in v.split("."))


def build_versions(releases, min_os):
    versions = []
    for rel in releases:
        tag = rel.get("tag_name") or ""
        if rel.get("draft") or not tag.startswith(TAG_PREFIX):
            continue
        asset = next((a for a in rel.get("assets", []) if a.get("name") == ASSET_NAME), None)
        if not asset:
            continue
        body = rel.get("body") or ""
        m = BUILD_RE.search(body)
        entry = {
            "version": tag[len(TAG_PREFIX):],
            "date": (rel.get("published_at") or rel.get("created_at") or "")[:10],
            "localizedDescription": BUILD_RE.sub("", body).strip(),
            "downloadURL": asset["browser_download_url"],
            "size": asset["size"],
            "minOSVersion": min_os,
        }
        if m:
            entry["buildVersion"] = m.group(1)
        versions.append(entry)
    # 첫 항목이 최신이어야 한다(SideStore는 versions[0]과 설치된 버전을 비교)
    versions.sort(key=lambda e: (version_key(e["version"]), int(e.get("buildVersion", "0"))), reverse=True)
    return versions


def make_source(versions, plist):
    latest = versions[0]
    app = {
        "name": "한롤",
        "bundleIdentifier": BUNDLE_ID,
        "developerName": "sc4ndal",
        "subtitle": "필름 룩 레트로 카메라",
        "localizedDescription": "필름·바디·렌즈를 골라 찍는 레트로 필름 카메라. 서명 안 된 테스트 빌드.",
        "iconURL": f"{SITE}/icon.png",
        "tintColor": "#E8A13A",
        "category": "photo-video",
        "versions": versions,
        "appPermissions": {
            "entitlements": [],
            "privacy": {k: plist[k] for k in PRIVACY_KEYS if k in plist},
        },
        # 예전 SideStore/AltStore가 읽는 키(최신 버전과 같은 값)
        "version": latest["version"],
        "versionDate": latest["date"],
        "versionDescription": latest["localizedDescription"],
        "downloadURL": latest["downloadURL"],
        "size": latest["size"],
    }
    return {
        "name": "한롤",
        "identifier": "io.github.sc4ndal.hanroll",
        "sourceURL": f"{SITE}/source.json",
        "subtitle": "한롤 테스트 빌드",
        "website": f"{SITE}/",
        "iconURL": f"{SITE}/icon.png",
        "tintColor": "#E8A13A",
        "apps": [app],
        "news": [],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default="sc4ndal/public_home_project")
    ap.add_argument("--plist", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--releases-json", help="API 대신 읽을 릴리스 목록 파일")
    args = ap.parse_args()

    with open(args.plist, "rb") as f:
        plist = plistlib.load(f)
    if args.releases_json:
        with open(args.releases_json) as f:
            releases = json.load(f)
    else:
        releases = fetch_releases(args.repo)

    with open(os.path.join(os.path.dirname(args.plist), "..", "project.yml")) as f:
        m = re.search(r'IPHONEOS_DEPLOYMENT_TARGET:\s*"?([\d.]+)', f.read())
    min_os = m.group(1) if m else "16.4"

    versions = build_versions(releases, min_os)
    if not versions:
        sys.exit(f"{TAG_PREFIX}* 릴리스에 {ASSET_NAME} 이 없습니다")
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(make_source(versions, plist), f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{args.out}: {len(versions)}개 버전, 최신 {versions[0]['version']}"
          f" (빌드 {versions[0].get('buildVersion', '?')})")


if __name__ == "__main__":
    main()
