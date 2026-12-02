# rc-bestand van lefthook (lefthook.yml, spec pin-toolchain): lefthook laadt dit in de hook-shell vóór de jobs van elke hook.
# Alleen als .toolchain een gewone map is (na `node scripts/kit/pin-toolchain.mjs` op een branch die de Node- of pnpm-pin
# verhoogt), komt de bin/ van de toolchain van de pin vóór op PATH. Anders draait er niets en verandert niets.
# Een fout hier breekt elke hook (spec, L4): POSIX sh, geen afbreken, elke fout ingeslikt; AC-9 en AC-10 toetsen het.
if [ -d .toolchain ] && [ ! -L .toolchain ]; then
  pin_toolchain_bin=$(node scripts/kit/pin-toolchain.mjs pad) || pin_toolchain_bin=''
  pin_toolchain_nl='
'
  case $pin_toolchain_bin in
    *:* | *"$pin_toolchain_nl"*) ;;
    /*) if [ -d "$pin_toolchain_bin" ]; then PATH="$pin_toolchain_bin:$PATH"; export PATH; fi ;;
  esac
  unset pin_toolchain_bin pin_toolchain_nl
fi
:
