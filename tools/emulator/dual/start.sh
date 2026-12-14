#!/usr/bin/env bash
# Run from any directory. Use only an existing, local emulator checkout.
set -euo pipefail
cd "$(dirname "$0")/../../.."
if [[ -z ${OM3_EMU:-} ]]; then
    for work in "${OM3_WORK:-$HOME/om3-work}" /opt/caduceus-om3-dev; do
        if [[ -r "$work/env.sh" ]]; then
            . "$work/env.sh"
            # A separate, verified overlay can coexist with a development checkout.
            if [[ -d "$work/dual-lab/om-emu/emu" ]]; then
                export OM3_EMU="$work/dual-lab/om-emu/emu"
            fi
            break
        fi
    done
fi
if [[ " $* " != *" --build-only "* ]]; then
    : "${OM3_EMU:?Set OM3_EMU or run research/setup.sh}"
fi
export OM3_REPO=$PWD
if [[ -n ${OM3_WORK:-} ]]; then
    export PATH="$OM3_WORK/node/bin:$OM3_WORK/venv/bin:$PATH"
fi
if [[ -z ${EP1_BIN:-}${EP1_STOCK:-}${EP1_V21:-}${EP1_V26:-} ]]; then
    if [[ -f ../ep1-test/DCOLYMP/E0689999.BIN ]]; then export EP1_STOCK=../ep1-test/DCOLYMP/E0689999.BIN; fi
    if [[ -f out-local/dual/ep1-21.bin ]]; then export EP1_V21=out-local/dual/ep1-21.bin; fi
    if [[ -f out-local/dual/ep1-26.bin ]]; then export EP1_V26=out-local/dual/ep1-26.bin; fi
fi
if [[ ${1:-} == --test ]]; then
    export OM_EMU_MODEL=E147
    if [[ -z ${OM3_TEST_CARD:-} && -f ${OM3_WORK:-}/card-blank.omsd ]]; then
        export OM3_TEST_CARD="$OM3_WORK/card-blank.omsd"
    fi
    exec node --test tools/emulator/dual/*.test.mjs
fi
if (($# == 0)); then
    if [[ -n ${EP1_V26:-} && -n ${OM3_TOOLCHAIN:-} ]]; then
        set -- --build --serve
        if [[ -z ${OM3_STOCK:-} ]]; then set -- "$@" --model E068; fi
    else
        set -- --serve --port 40680
    fi
fi
# Match the existing WSL build environment in research/focus-assist/local-build.sh.
# An explicitly empty OM3_BUILD_IMAGE selects native Python.
if [[ " $* " == *" --build "* || " $* " == *" --build-only "* ]]; then
    if [[ -n ${WSL_DISTRO_NAME:-} && ! -v OM3_BUILD_IMAGE && " $* " != *" --model E068 "* ]] &&
       command -v docker >/dev/null && docker image inspect caduceus-om3-dev:zh-cn >/dev/null 2>&1; then
        export OM3_BUILD_IMAGE=caduceus-om3-dev:zh-cn
    fi
fi
exec node tools/emulator/dual/run.mjs "$@"
