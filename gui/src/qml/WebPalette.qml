import QtQuick

// Colours and sizes of the web version (stream-web frontend/src/styles.css), so the console list
// and the stream badges look the same in both. QML colours are #AARRGGBB.
QtObject {
    readonly property color bg: "#0d1117"
    readonly property color card: "#161b22"
    readonly property color line: "#30363d"
    readonly property color text: "#e6edf3"
    readonly property color muted: "#8b949e"
    readonly property color accent: "#2f81f7"
    readonly property color ok: "#3fb950"
    readonly property color warn: "#d29922"
    readonly property color err: "#f85149"
    // logo colours
    readonly property color red: "#de0029"
    readonly property color yellow: "#f2c200"
    readonly property color teal: "#00ac9f"
    readonly property color blue: "#326db3"
    // the web is 15 px; this app's base font is 20 px (qtquickcontrols2.conf)
    readonly property real u: 4 / 3
}
