import QtQuick
import QtQuick.Layouts
import QtQuick.Controls
import QtQuick.Controls.Material

import org.streetpea.chiaking

// A console on the home screen, after the web's HostCard (.host-card in styles.css): name and
// state, chips, the connection mode (FS-17) and the actions. The controller drives it from
// MainView; the glyphs on the selected card say which button does what.
Item {
    id: card

    required property var host        // an entry of Chiaki.hosts
    property bool current: false
    property string connectionLabel
    signal play()
    signal wake()
    signal remove()
    signal pin()

    WebPalette { id: web }

    readonly property string hostState: host.state || ""
    readonly property bool psn: !!host.duid && !host.discovered && !host.node
    readonly property bool ready: hostState === "ready"
    readonly property bool standby: hostState === "standby"
    readonly property bool needsRegistration: !host.registered && !host.node
    readonly property bool canWake: host.registered && !host.duid && !host.discovered && !host.node
    readonly property bool canRemove: host.manual || (host.discovered && !host.registered)
    readonly property bool canPin: host.registered && !host.node

    readonly property string stateLabel: {
        let t;
        if (psn)
            t = qsTr("PlayStation Network");
        else if (ready)
            t = qsTr("Encendida");
        else if (standby)
            t = qsTr("En reposo");
        else
            t = qsTr("Sin respuesta");
        if (!host.registered)
            t += host.node ? qsTr(" · sin registrar en el nodo") : qsTr(" · sin registrar");
        return t;
    }

    readonly property string playLabel: {
        if (host.unavailable)
            return qsTr("No disponible");
        if (host.node && !host.registered)
            return qsTr("Regístrala en la web");
        if (needsRegistration)
            return host.duid ? qsTr("Registrar automáticamente") : qsTr("Registrar");
        if (standby)
            return qsTr("Despertar y jugar");
        return qsTr("Jugar");
    }

    readonly property var chips: {
        let c = [];
        if (host.ps5 !== undefined)
            c.push(host.ps5 ? "PS5" : "PS4");
        if (!psn) {
            let address = host.address || host.consoleAddress;
            c.push(Chiaki.settings.streamerMode ? qsTr("dirección oculta") : (address || qsTr("sin dirección")));
        }
        if (host.manual)
            c.push(qsTr("por IP"));
        if (host.node)
            c.push(qsTr("Nodo de casa"));
        else if (psn)
            c.push(qsTr("Internet"));
        else if (host.discovered)
            c.push(qsTr("Red local"));
        return c;
    }

    // A web button (button / button.primary / .icon-button in styles.css), with the controller
    // glyph on the left while the card is selected.
    component WebButton: Rectangle {
        id: button
        property string text
        property url iconSource
        property url hint
        property bool primary: false
        property bool dimmed: false
        signal clicked()

        implicitHeight: 40 * web.u
        implicitWidth: text ? label.implicitWidth + 28 * web.u + (hintImage.visible ? hintImage.width + 8 : 0) : implicitHeight
        radius: (text ? 8 : 10) * web.u
        opacity: dimmed ? 0.6 : 1
        border.width: 1
        border.color: primary ? "#2563eb" : (mouse.containsMouse ? web.muted : web.line)
        gradient: primary ? primaryGradient : null
        color: primary ? "transparent" : (mouse.containsMouse ? "#14ffffff" : (text ? "#21262d" : "#0affffff"))

        Gradient {
            id: primaryGradient
            GradientStop { position: 0; color: mouse.containsMouse ? "#5a96f8" : "#3b82f6" }
            GradientStop { position: 1; color: "#2563eb" }
        }

        Row {
            anchors.centerIn: parent
            spacing: 8
            Image {
                id: hintImage
                anchors.verticalCenter: parent.verticalCenter
                visible: card.current && button.hint != ""
                width: 26
                height: 26
                sourceSize: Qt.size(width, height)
                source: button.hint
            }
            Image {
                anchors.verticalCenter: parent.verticalCenter
                visible: button.iconSource != "" && !hintImage.visible
                width: 22 * web.u
                height: 22 * web.u
                sourceSize: Qt.size(width, height)
                source: button.iconSource
            }
            Label {
                id: label
                anchors.verticalCenter: parent.verticalCenter
                visible: button.text
                text: button.text
                color: button.primary ? "#ffffff" : web.text
                font.weight: button.primary ? Font.DemiBold : Font.Normal
            }
        }

        MouseArea {
            id: mouse
            anchors.fill: parent
            hoverEnabled: true
            onClicked: button.clicked()
        }
    }

    // Focus ring of the selected card
    Rectangle {
        anchors.fill: body
        anchors.margins: -5
        radius: body.radius + 5
        color: "transparent"
        border.width: 3
        border.color: "#592f81f7"
        visible: card.current
    }

    Rectangle {
        id: body
        anchors.fill: parent
        radius: 16 * web.u
        border.width: card.current ? 2 : 1
        border.color: card.current ? web.accent : "#14ffffff"
        gradient: Gradient {
            GradientStop { position: 0; color: "#1b2230" }
            GradientStop { position: 1; color: "#141a24" }
        }

        // The strip in the logo colours along the top edge; full when the console is on
        Item {
            anchors { top: parent.top; left: parent.left; right: parent.right }
            height: 3 * web.u
            clip: true
            opacity: card.ready ? 1 : 0.35
            Rectangle {
                width: body.width
                height: body.radius * 2
                radius: body.radius
                gradient: Gradient {
                    orientation: Gradient.Horizontal
                    GradientStop { position: 0; color: web.blue }
                    GradientStop { position: 0.33; color: web.teal }
                    GradientStop { position: 0.66; color: web.yellow }
                    GradientStop { position: 1; color: web.red }
                }
            }
        }

        MouseArea {
            anchors.fill: parent
            onClicked: card.play()
        }

        ColumnLayout {
            anchors {
                fill: parent
                margins: 16 * web.u
            }
            spacing: 10 * web.u

            ColumnLayout {
                Layout.fillWidth: true
                spacing: 2 * web.u

                Label {
                    Layout.fillWidth: true
                    text: card.host.name || card.host.mac || ""
                    font.pixelSize: 19 * web.u
                    font.bold: true
                    color: web.text
                    elide: Text.ElideRight
                }

                RowLayout {
                    spacing: 6 * web.u
                    Rectangle {
                        width: 8 * web.u
                        height: width
                        radius: width / 2
                        color: card.ready ? web.ok : card.standby ? web.warn : card.psn ? web.accent : web.muted
                        border.width: card.ready ? 3 : 0
                        border.color: "#333fb950"
                    }
                    Label {
                        text: card.stateLabel
                        font.pixelSize: 13 * web.u
                        color: web.muted
                    }
                }
            }

            Flow {
                Layout.fillWidth: true
                spacing: 6 * web.u
                Repeater {
                    model: card.chips
                    Rectangle {
                        required property string modelData
                        height: chipLabel.implicitHeight + 6 * web.u
                        width: chipLabel.implicitWidth + 18 * web.u
                        radius: height / 2
                        color: "#0dffffff"
                        border.width: 1
                        border.color: "#14ffffff"
                        Label {
                            id: chipLabel
                            anchors.centerIn: parent
                            text: parent.modelData
                            font.pixelSize: 12 * web.u
                            color: "#c9d1d9"
                        }
                    }
                }
            }

            // Connection mode (FS-17): D-pad left / right on the selected card
            Rectangle {
                Layout.fillWidth: true
                implicitHeight: modeRow.implicitHeight + 10 * web.u
                radius: 10 * web.u
                color: card.current ? "#262f81f7" : "transparent"
                border.width: 1
                border.color: card.host.unavailable ? web.warn : (card.current ? web.accent : "#14ffffff")
                RowLayout {
                    id: modeRow
                    anchors {
                        fill: parent
                        leftMargin: 12 * web.u
                        rightMargin: 12 * web.u
                    }
                    Label {
                        text: qsTr("Conexión")
                        font.pixelSize: 13 * web.u
                        color: web.muted
                    }
                    Item { Layout.fillWidth: true }
                    Label {
                        text: "◀  " + card.connectionLabel + "  ▶"
                        font.pixelSize: 14 * web.u
                        font.weight: Font.DemiBold
                        color: card.host.unavailable ? web.warn : web.text
                    }
                }
            }

            Label {
                Layout.fillWidth: true
                visible: !!card.host.app
                text: "▶ " + (card.host.app || "")
                font.pixelSize: 13 * web.u
                color: web.teal
                elide: Text.ElideRight
            }

            Label {
                Layout.fillWidth: true
                visible: !!card.host.unavailable
                text: qsTr("No se llega con este modo ahora. Cámbialo con ◀ ▶.")
                font.pixelSize: 13 * web.u
                color: web.warn
                wrapMode: Text.Wrap
            }

            Item { Layout.fillHeight: true }

            RowLayout {
                Layout.fillWidth: true
                spacing: 8 * web.u

                WebButton {
                    Layout.fillWidth: true
                    primary: true
                    dimmed: !!card.host.unavailable || (card.host.node && !card.host.registered)
                    text: card.playLabel
                    hint: root.controllerButton("cross")
                    onClicked: card.play()
                }
                WebButton {
                    visible: card.canWake
                    iconSource: "qrc:/icons/web-power.svg"
                    hint: root.controllerButton("pyramid")
                    onClicked: card.wake()
                }
                WebButton {
                    visible: card.canPin
                    iconSource: "qrc:/icons/web-key.svg"
                    hint: "qrc:/icons/l1.svg"
                    onClicked: card.pin()
                }
                WebButton {
                    visible: card.canRemove
                    iconSource: card.host.manual ? "qrc:/icons/web-trash.svg" : "qrc:/icons/web-eyeoff.svg"
                    hint: root.controllerButton("box")
                    onClicked: card.remove()
                }
            }
        }
    }
}
