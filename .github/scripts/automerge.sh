#!/usr/bin/env bash
# PR 자동 병합. 테스트 워크플로(floorplan.yml, pages.yml)의 automerge 작업이 부른다.
#
# 이 PR 의 head 커밋에 대해 pull_request 로 돈 모든 워크플로가 끝나고 통과했을 때만 PR 의 대상 브랜치로 스쿼시 병합한다.
# 두 폴더를 함께 바꾼 PR 은 워크플로가 둘 돌므로, 먼저 끝난 쪽은 기다리고 마지막에 끝난 쪽이 병합한다.
# (먼저 끝난 쪽이 병합해 버리면 아직 도는 다른 폴더의 테스트를 건너뛰게 된다.)
#
# 필요한 환경 변수: GH_TOKEN, REPO(owner/name), PR(번호), HEAD_SHA(테스트한 커밋)
# DRY_RUN=1 이면 병합하지 않고 판단만 출력한다. WAIT_SECONDS 는 아래 참고.
# 이번 실행이 병합했으면 GITHUB_OUTPUT 에 merged=true 를 남긴다 (배포는 병합한 쪽 한 곳에서만 시작하도록).
# 자동 병합 작업의 이름은 반드시 automerge 로 둔다 (아래에서 이 이름의 작업은 검사 대상에서 뺀다).
set -euo pipefail

pr_json=$(gh api "repos/$REPO/pulls/$PR")
if [ "$(jq -r .merged <<<"$pr_json")" = true ]; then echo "이미 병합된 PR 입니다."; exit 0; fi
if [ "$(jq -r .state <<<"$pr_json")" != open ]; then echo "닫힌 PR 이라 병합하지 않습니다."; exit 0; fi
if [ "$(jq -r .draft <<<"$pr_json")" = true ]; then echo "초안(draft) PR 이라 병합하지 않습니다."; exit 0; fi
head=$(jq -r .head.sha <<<"$pr_json")
if [ "$head" != "$HEAD_SHA" ]; then
  echo "테스트한 뒤 새 커밋($head)이 올라와 이번 실행은 병합하지 않습니다. 새 커밋의 테스트가 이어서 판단합니다."
  exit 0
fi

# 이 커밋에 대해 pull_request 로 돈 워크플로마다 가장 최근 실행만 본다 (다시 시작돼 취소된 예전 실행은 무시)
scan() {
  waiting=()
  failed=()
  local runs jobs bad id name
  runs=$(gh api "repos/$REPO/actions/runs?event=pull_request&head_sha=$HEAD_SHA&per_page=100" \
    --jq '[.workflow_runs | group_by(.workflow_id)[] | max_by(.run_number) | {id, name}]')
  while IFS=$'\t' read -r id name; do
    jobs=$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100" --jq '[.jobs[] | select(.name != "automerge")]')
    if [ "$(jq length <<<"$jobs")" -eq 0 ]; then
      waiting+=("$name")   # 막 시작해 작업 목록이 아직 없음
      continue
    fi
    if [ "$(jq '[.[] | select(.status != "completed")] | length' <<<"$jobs")" -gt 0 ]; then
      waiting+=("$name")
    fi
    bad=$(jq -r '[.[] | select(.status == "completed" and (.conclusion | IN("success", "skipped", "neutral") | not)) | .name] | join(", ")' <<<"$jobs")
    if [ -n "$bad" ]; then
      failed+=("$name: $bad")
    fi
    echo "검사: $name (실행 $id) $(jq -r 'map("\(.name)=\(.conclusion // .status)") | join(" ")' <<<"$jobs")"
  done < <(jq -r '.[] | [.id, .name] | @tsv' <<<"$runs")
}

# WAIT_SECONDS 를 주면 automerge 작업이 없는 다른 워크플로가 끝날 때까지 그만큼 기다린다
deadline=$(( $(date +%s) + ${WAIT_SECONDS:-0} ))
while :; do
  scan
  if [ ${#failed[@]} -gt 0 ]; then
    echo "::notice::통과하지 못한 검사가 있어 병합하지 않습니다: ${failed[*]}"
    exit 0
  fi
  [ ${#waiting[@]} -eq 0 ] && break
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "아직 도는 검사가 있어 병합은 그쪽이 끝날 때 합니다: ${waiting[*]}"
    exit 0
  fi
  echo "다른 검사가 끝나길 기다립니다: ${waiting[*]}"
  sleep 20
done
if [ "${DRY_RUN:-}" = 1 ]; then
  echo "모든 검사 통과: 병합 조건을 채웠습니다 (DRY_RUN 이라 병합하지 않음)."
  exit 0
fi

if gh api -X PUT "repos/$REPO/pulls/$PR/merge" -f merge_method=squash -f sha="$HEAD_SHA" --jq .message; then
  echo "merged=true" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi
# 다른 워크플로의 automerge 가 같은 순간에 먼저 병합했을 수 있다
if [ "$(gh api "repos/$REPO/pulls/$PR" --jq .merged)" = true ]; then
  echo "다른 워크플로가 먼저 병합했습니다."
  exit 0
fi
exit 1
