import QtQuick
import QtQuick.Layouts
import QtQuick.Controls
import QtQuick.Controls.Material
import QtQuick.Shapes

import org.streetpea.chiaking

// Home screen, laid out like the web version's (stream-web HostsView): the logo, the state of the
// home node, and the consoles as cards. Same actions and controller buttons as chiaki-ng's list.
Pane {
    padding: 0
    id: consolePane

    WebPalette { id: web }

    // The consoles to show, with their index in Chiaki.hosts (what the backend calls take)
    readonly property var shownHosts: {
        let out = [];
        const hosts = Chiaki.hosts;
        for (let i = 0; i < hosts.length; i++) {
            if (hosts[i].display)
                out.push({ host: hosts[i], index: i });
        }
        return out;
    }
    readonly property var currentEntry: hostsView.currentIndex >= 0 && hostsView.currentIndex < shownHosts.length ? shownHosts[hostsView.currentIndex] : null
    // Keeps the selection on the same console when the list refreshes (discovery, node, PSN)
    property string selectedKey

    function hostKey(host) { return (host.node ? "node:" : "") + (host.mac || host.name || ""); }

    function restoreSelection() {
        let i = shownHosts.findIndex((e) => hostKey(e.host) === selectedKey);
        hostsView.currentIndex = i >= 0 ? i : (shownHosts.length ? 0 : -1);
    }
    onShownHostsChanged: restoreSelection()

    function select(step) {
        if (!shownHosts.length)
            return;
        hostsView.currentIndex = (hostsView.currentIndex + step + shownHosts.length) % shownHosts.length;
        selectedKey = hostKey(shownHosts[hostsView.currentIndex].host);
    }

    function connectionLabel(mode) {
        switch (mode) {
        case "lan": return qsTr("LAN");
        case "tailscale": return qsTr("Tailscale");
        case "internet": return qsTr("Internet");
        default: return qsTr("Automático");
        }
    }

    function connectToHost(entry) {
        if (!entry)
            return;
        const host = entry.host;
        if (host.unavailable) {
            root.showConfirmDialog(qsTr("Connection unavailable"),
                qsTr("%1 can't be reached with the connection mode \"%2\" right now.").arg(host.name).arg(connectionLabel(host.connection)) + "\n\n" +
                qsTr("Press left or right on the console to choose another mode."), () => {});
            return;
        }
        if (host.discovered)
            Chiaki.connectToHost(entry.index, host.name);
        else
            Chiaki.connectToHost(entry.index);
    }

    function wakeUpHost(entry) {
        if (!entry || entry.host.node)
            return; // the node wakes it when connecting
        if (!entry.host.discovered && !entry.host.duid)
            Chiaki.wakeUpHost(entry.index);
    }

    function deleteHost(entry) {
        if (!entry)
            return;
        const host = entry.host;
        if (host.manual)
            root.showConfirmDialog(qsTr("Delete Console"), qsTr("Are you sure you want to delete this console?"), () => Chiaki.deleteHost(entry.index));
        else if (host.discovered && !host.registered)
            root.showConfirmDialog(qsTr("Hide Console"), qsTr("Are you sure you want to hide this console?") + "\n\n" + qsTr("Note: You can unhide from the Consoles section of the Settings under Hidden Consoles"), () => Chiaki.hideHost(host.mac, host.name));
    }

    function setConsolePin(entry) {
        if (entry && entry.host.registered && !entry.host.node)
            root.showConsolePinDialog(entry.index);
    }

    StackView.onActivated: {
        forceActiveFocus(Qt.TabFocusReason);
        if(!Chiaki.autoConnect && !root.initialAsk && !Chiaki.window.directStream)
        {
            root.initialAsk = true;
            if(Chiaki.settings.addSteamShortcutAsk && (typeof Chiaki.createSteamShortcut === "function"))
                root.showRemindDialog(qsTr("Official Steam artwork + controller layout"), qsTr("Would you like to either create a new non-Steam game for chiaki-ng\nor update an existing non-Steam game with the official artwork and controller layout?") + "\n\n" + qsTr("(Note: If you select no now and want to do this later, click the button or press R3 from the main menu.)"), false, () => root.showSteamShortcutDialog(true));
            else if(Chiaki.settings.remotePlayAsk)
            {
                if(!Chiaki.settings.psnRefreshToken || !Chiaki.settings.psnAuthToken || !Chiaki.settings.psnAuthTokenExpiry || !Chiaki.settings.psnAccountId)
                    root.showRemindDialog(qsTr("Remote Play via PSN"), qsTr("Would you like to connect to PSN?\nThis enables:\n- Automatic registration\n- Playing outside of your home network without port forwarding?") + "\n\n" + qsTr("(Note: If you select no now and want to do this later, go to the Config section of the settings.)"), true, () => root.showPSNTokenDialog(false));
                else
                    Chiaki.settings.remotePlayAsk = false;
            }
        }
    }
    Keys.onUpPressed: select(-1)
    Keys.onDownPressed: select(1)
    // FS-17: D-pad left / right changes how the selected console is reached
    Keys.onLeftPressed: if (currentEntry) Chiaki.cycleConnectionMode(currentEntry.index, -1)
    Keys.onRightPressed: if (currentEntry) Chiaki.cycleConnectionMode(currentEntry.index, 1)
    Keys.onMenuPressed: root.showSettingsDialog()
    Keys.onReturnPressed: connectToHost(currentEntry)
    Keys.onYesPressed: wakeUpHost(currentEntry)
    Keys.onNoPressed: deleteHost(currentEntry)
    Keys.onEscapePressed: root.showConfirmDialog(qsTr("Quit"), qsTr("Are you sure you want to quit?"), () => Qt.quit())
    Keys.onPressed: (event) => {
        if (event.modifiers)
            return;
        switch (event.key) {
        case Qt.Key_PageUp:
            setConsolePin(currentEntry);
            event.accepted = true;
            break;
        case Qt.Key_PageDown:
            if (Chiaki.settings.psnAuthToken) Chiaki.refreshPsnToken();
            event.accepted = true;
            break;
        case Qt.Key_F1:
            if (typeof Chiaki.createSteamShortcut === "function") root.showSteamShortcutDialog(false);
            event.accepted = true;
            break;
        case Qt.Key_F2:
            root.showManualHostDialog();
            event.accepted = true;
            break;
        }
    }

    // body:has(.content) in styles.css: dark background with two soft glows in the logo colours
    background: Rectangle {
        color: web.bg
        Shape {
            anchors.fill: parent
            ShapePath {
                strokeWidth: -1
                fillGradient: RadialGradient {
                    centerX: consolePane.width * 0.1; centerY: -consolePane.height * 0.1
                    focalX: centerX; focalY: centerY
                    centerRadius: Math.max(consolePane.width, consolePane.height) * 0.6
                    focalRadius: 0
                    GradientStop { position: 0; color: "#22326db3" }
                    GradientStop { position: 0.6; color: "#00326db3" }
                }
                startX: 0; startY: 0
                PathLine { x: consolePane.width; y: 0 }
                PathLine { x: consolePane.width; y: consolePane.height }
                PathLine { x: 0; y: consolePane.height }
                PathLine { x: 0; y: 0 }
            }
            ShapePath {
                strokeWidth: -1
                fillGradient: RadialGradient {
                    centerX: consolePane.width * 1.1; centerY: 0
                    focalX: centerX; focalY: centerY
                    centerRadius: Math.max(consolePane.width, consolePane.height) * 0.45
                    focalRadius: 0
                    GradientStop { position: 0; color: "#1800ac9f" }
                    GradientStop { position: 0.6; color: "#0000ac9f" }
                }
                startX: 0; startY: 0
                PathLine { x: consolePane.width; y: 0 }
                PathLine { x: consolePane.width; y: consolePane.height }
                PathLine { x: 0; y: consolePane.height }
                PathLine { x: 0; y: 0 }
            }
        }
    }

    // .icon-button in styles.css, with the controller button that does the same
    component IconButton: Rectangle {
        id: iconButton
        property url iconSource
        property url hint
        property bool checked: false
        property string tip
        signal clicked()

        width: 44 * web.u
        height: width
        radius: 12 * web.u
        color: checked ? "#262f81f7" : (mouse.containsMouse ? "#14ffffff" : "#0affffff")
        border.width: 1
        border.color: checked ? web.accent : "#14ffffff"

        Image {
            anchors.centerIn: parent
            width: 24 * web.u
            height: width
            sourceSize: Qt.size(width, height)
            source: iconButton.iconSource
        }
        Image {
            anchors { right: parent.right; bottom: parent.bottom; margins: -4 }
            visible: iconButton.hint != ""
            width: 24
            height: 24
            sourceSize: Qt.size(width, height)
            source: iconButton.hint
        }
        MouseArea {
            id: mouse
            anchors.fill: parent
            hoverEnabled: true
            onClicked: iconButton.clicked()
        }
        ToolTip.visible: mouse.containsMouse && tip
        ToolTip.text: tip
        ToolTip.delay: 600
    }

    // A controller button and what it does here
    component Legend: Row {
        property url icon
        property string text
        spacing: 6
        Image {
            anchors.verticalCenter: parent.verticalCenter
            width: 24; height: 24
            sourceSize: Qt.size(width, height)
            source: parent.icon
        }
        Label {
            anchors.verticalCenter: parent.verticalCenter
            text: parent.text
            font.pixelSize: 13 * web.u
            color: web.muted
        }
    }

    ColumnLayout {
        id: content
        anchors {
            fill: parent
            topMargin: 20 * web.u
            bottomMargin: 12 * web.u
        }
        width: parent.width
        spacing: 20 * web.u

        // .home-header
        RowLayout {
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: Math.min(consolePane.width - 32 * web.u, 1240 * web.u)
            spacing: 14 * web.u

            Image {
                Layout.preferredWidth: 52 * web.u
                Layout.preferredHeight: 40 * web.u
                fillMode: Image.PreserveAspectFit
                source: "qrc:/icons/web-logo.webp"
                sourceSize: Qt.size(140, 106)
                smooth: true
                mipmap: true
            }

            ColumnLayout {
                Layout.fillWidth: true
                spacing: 2
                Label {
                    text: "chiaki"
                    font.pixelSize: 26 * web.u
                    font.bold: true
                    font.letterSpacing: -0.5
                    color: web.text
                }
                RowLayout {
                    spacing: 6 * web.u
                    readonly property string nodeStatus: Chiaki.nodeStatus
                    readonly property color tone: nodeStatus === "ok" ? web.ok : nodeStatus === "checking" ? web.warn : nodeStatus === "error" ? web.err : (Chiaki.discoveryEnabled ? web.ok : web.muted)
                    Rectangle {
                        width: 8 * web.u
                        height: width
                        radius: width / 2
                        color: parent.tone
                    }
                    Label {
                        font.pixelSize: 13 * web.u
                        color: parent.tone
                        text: {
                            switch (parent.nodeStatus) {
                            case "ok": return qsTr("Nodo de casa conectado");
                            case "checking": return qsTr("Conectando con el nodo de casa…");
                            case "error": return qsTr("Sin conexión con el nodo de casa");
                            }
                            return Chiaki.discoveryEnabled ? qsTr("Buscando consolas en la red") : qsTr("Búsqueda en la red apagada");
                        }
                    }
                }
            }

            IconButton {
                iconSource: "qrc:/icons/web-search.svg"
                checked: Chiaki.discoveryEnabled
                tip: qsTr("Buscar consolas en la red")
                onClicked: Chiaki.discoveryEnabled = !Chiaki.discoveryEnabled
            }
            IconButton {
                visible: Chiaki.settings.psnAuthToken
                iconSource: "qrc:/icons/web-refresh.svg"
                hint: "qrc:/icons/r1.svg"
                tip: qsTr("Actualizar consolas de PSN")
                onClicked: Chiaki.refreshPsnToken()
            }
            IconButton {
                iconSource: "qrc:/icons/web-plus.svg"
                hint: "qrc:/icons/r3.svg"
                tip: qsTr("Agregar consola por IP")
                onClicked: root.showManualHostDialog()
            }
            IconButton {
                visible: typeof Chiaki.createSteamShortcut === "function"
                iconSource: "qrc:/icons/web-gamepad.svg"
                hint: "qrc:/icons/l3.svg"
                tip: qsTr("Acceso directo en Steam")
                onClicked: root.showSteamShortcutDialog(false)
            }
            IconButton {
                iconSource: "qrc:/icons/web-gear.svg"
                hint: "qrc:/icons/options.svg"
                tip: qsTr("Ajustes")
                onClicked: root.showSettingsDialog()
            }
            IconButton {
                iconSource: "qrc:/icons/web-close.svg"
                tip: qsTr("Salir")
                onClicked: Qt.quit()
            }
        }

        // .host-grid
        GridView {
            id: hostsView
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: Math.min(consolePane.width - 32 * web.u, 1240 * web.u) + 14 * web.u
            Layout.fillHeight: true
            readonly property int columns: Math.max(1, Math.floor(width / (330 * web.u)))
            cellWidth: Math.floor(width / columns)
            cellHeight: 300 * web.u
            clip: true
            focus: false
            keyNavigationEnabled: false
            boundsBehavior: Flickable.StopAtBounds
            currentIndex: -1
            highlightFollowsCurrentItem: false
            model: consolePane.shownHosts
            onCurrentIndexChanged: positionViewAtIndex(currentIndex, GridView.Contain)
            Component.onCompleted: consolePane.restoreSelection()

            delegate: Item {
                id: cell
                required property var modelData
                required property int index
                width: hostsView.cellWidth
                height: hostsView.cellHeight

                HostCard {
                    anchors {
                        fill: parent
                        rightMargin: 14 * web.u
                        bottomMargin: 14 * web.u
                    }
                    host: cell.modelData.host
                    current: cell.index === hostsView.currentIndex
                    connectionLabel: consolePane.connectionLabel(cell.modelData.host.connection)
                    onPlay: {
                        consolePane.select(cell.index - hostsView.currentIndex);
                        consolePane.connectToHost(cell.modelData);
                    }
                    onWake: consolePane.wakeUpHost(cell.modelData)
                    onRemove: consolePane.deleteHost(cell.modelData)
                    onPin: consolePane.setConsolePin(cell.modelData)
                }
            }

            // .card.empty
            Rectangle {
                visible: consolePane.shownHosts.length === 0
                anchors { left: parent.left; right: parent.right; rightMargin: 14 * web.u }
                height: emptyColumn.implicitHeight + 28 * web.u
                radius: 14 * web.u
                color: web.card
                border.width: 1
                border.color: web.line
                ColumnLayout {
                    id: emptyColumn
                    anchors { fill: parent; margins: 14 * web.u; leftMargin: 16 * web.u; rightMargin: 16 * web.u }
                    spacing: 6 * web.u
                    Label {
                        text: qsTr("No se encontraron consolas")
                        font.pixelSize: 19 * web.u
                        font.bold: true
                        color: web.text
                    }
                    Label {
                        Layout.fillWidth: true
                        wrapMode: Text.Wrap
                        color: web.muted
                        text: Chiaki.nodeStatus === "error"
                            ? qsTr("El nodo de casa no responde. Revisa que Tailscale esté activo, o la dirección del nodo en Ajustes → Remote.")
                            : qsTr("Las de la red de casa aparecen solas. Si tu PS5 está en otra subred, agrégala por IP.")
                    }
                    Rectangle {
                        Layout.topMargin: 4 * web.u
                        implicitWidth: addLabel.implicitWidth + 60 * web.u
                        implicitHeight: 40 * web.u
                        radius: 8 * web.u
                        border.width: 1
                        border.color: "#2563eb"
                        gradient: Gradient {
                            GradientStop { position: 0; color: "#3b82f6" }
                            GradientStop { position: 1; color: "#2563eb" }
                        }
                        Row {
                            anchors.centerIn: parent
                            spacing: 8
                            Image {
                                anchors.verticalCenter: parent.verticalCenter
                                width: 26; height: 26
                                sourceSize: Qt.size(width, height)
                                source: "qrc:/icons/r3.svg"
                            }
                            Label {
                                id: addLabel
                                anchors.verticalCenter: parent.verticalCenter
                                text: qsTr("Agregar consola")
                                color: "#ffffff"
                                font.weight: Font.DemiBold
                            }
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: root.showManualHostDialog()
                        }
                    }
                }
            }
        }

        // What the controller buttons do here
        RowLayout {
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: Math.min(consolePane.width - 32 * web.u, 1240 * web.u)
            spacing: 18 * web.u

            Legend { icon: root.controllerButton("cross"); text: qsTr("Jugar") }
            Label { text: "◀ ▶  " + qsTr("Conexión"); font.pixelSize: 13 * web.u; color: web.muted }
            Legend { icon: root.controllerButton("pyramid"); text: qsTr("Despertar"); visible: !!consolePane.currentEntry && consolePane.currentEntry.host.registered && !consolePane.currentEntry.host.duid && !consolePane.currentEntry.host.discovered && !consolePane.currentEntry.host.node }
            Legend { icon: root.controllerButton("circle"); text: qsTr("Salir") }
            Item { Layout.fillWidth: true }
            Label {
                text: Qt.application.version
                font.pixelSize: 13 * web.u
                color: web.muted
            }
        }
    }
}
