// src/lib/useFocusTools.js — React hook over src/lib/focusTools.js.
// Returns the signed-in person's Focus tools flags and a setter. Re-reads
// when any screen changes them, or when "who am I" changes on this device.
import { useEffect, useState, useCallback } from "react";
import { FOCUS_EVENT, currentPersonKey, readFocusTools, saveFocusTools, setAllFocusTools } from "./focusTools.js";

export function useFocusTools() {
  var [personKey, setPersonKey] = useState(function () { return currentPersonKey(); });
  var [flags, setFlags] = useState(function () { return readFocusTools(currentPersonKey()); });

  useEffect(function () {
    function refresh() {
      var k = currentPersonKey();
      setPersonKey(k);
      setFlags(readFocusTools(k));
    }
    window.addEventListener(FOCUS_EVENT, refresh);
    window.addEventListener("af-myPersonId-changed", refresh);
    window.addEventListener("storage", refresh);
    return function () {
      window.removeEventListener(FOCUS_EVENT, refresh);
      window.removeEventListener("af-myPersonId-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  // setFocusTool("nextStep", true) or setFocusTool({ nextStep: true, ... })
  var setFocusTool = useCallback(function (idOrPatch, value) {
    var patch = typeof idOrPatch === "string" ? { [idOrPatch]: !!value } : idOrPatch;
    setFlags(saveFocusTools(currentPersonKey(), patch));
  }, []);
  var setAll = useCallback(function (on) { setFlags(setAllFocusTools(currentPersonKey(), on)); }, []);

  return { flags: flags, setFocusTool: setFocusTool, setAll: setAll, personKey: personKey };
}
