#!/bin/bash
# Reference art with Codex's image tool: one process per scene, all at once.
# bash design/ref/run-codex.sh 2-window 3-hide ...   (scene = prompts/<scene>.txt; style.txt goes first)
#  [IMG=<path>] attaches an input image (the plan map) to every scene given.
# The image lands in ~/.codex/generated_images/<session>/; the last message (out/<scene>.txt) names it.
cd "$(dirname "$0")"
mkdir -p out
for s in "$@"; do
 { cat prompts/style.txt; echo; cat "prompts/$s.txt"; echo; echo "画像生成ツールで 1 枚だけ作り、保存した画像の絶対パスを最後に 1 行で書いてください。"; } > "out/$s.prompt.txt"
 extra=(); [ -n "$IMG" ] && extra=(-i "$IMG")
 codex exec --skip-git-repo-check -s read-only -m gpt-6.1-sol -c model_reasoning_effort=high "${extra[@]}" -o "out/$s.txt" - < "out/$s.prompt.txt" > "out/$s.log" 2>&1 &
done
wait
for s in "$@"; do echo "== $s"; tail -3 "out/$s.txt" 2>/dev/null; done
