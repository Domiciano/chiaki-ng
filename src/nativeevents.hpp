// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// DualSense events for native clients (TS-18): chiaki-ng's node transport turns these `control`
// messages back into the same ChiakiEvent, so adaptive triggers, the light bar and the player
// index work as in a direct session. Browsers never get them.
//
//   {"type":"event","event":"trigger_effects","typeLeft":n,"typeRight":n,"left":[10],"right":[10]}
//   {"type":"event","event":"led","rgb":[r,g,b]}
//   {"type":"event","event":"player_index","index":n}
//   {"type":"event","event":"haptic_intensity","intensity":n}   (ChiakiDualSenseEffectIntensity)
//   {"type":"event","event":"trigger_intensity","intensity":n}
//   {"type":"event","event":"motion_reset"}

#pragma once

#include <chiaki/session.h>
#include <nlohmann/json.hpp>

#include <optional>

namespace bridge {

inline std::optional<nlohmann::json> NativeEventJson(const ChiakiEvent &e)
{
	using nlohmann::json;
	switch(e.type)
	{
		case CHIAKI_EVENT_TRIGGER_EFFECTS:
		{
			json l = json::array(), r = json::array();
			for(int i = 0; i < 10; i++)
			{
				l.push_back(e.trigger_effects.left[i]);
				r.push_back(e.trigger_effects.right[i]);
			}
			return json{{"type", "event"}, {"event", "trigger_effects"}, {"typeLeft", e.trigger_effects.type_left},
				{"typeRight", e.trigger_effects.type_right}, {"left", l}, {"right", r}};
		}
		case CHIAKI_EVENT_LED_COLOR:
			return json{{"type", "event"}, {"event", "led"}, {"rgb", {e.led_state[0], e.led_state[1], e.led_state[2]}}};
		case CHIAKI_EVENT_PLAYER_INDEX:
			return json{{"type", "event"}, {"event", "player_index"}, {"index", e.player_index}};
		case CHIAKI_EVENT_HAPTIC_INTENSITY:
			return json{{"type", "event"}, {"event", "haptic_intensity"}, {"intensity", static_cast<int>(e.intensity)}};
		case CHIAKI_EVENT_TRIGGER_INTENSITY:
			return json{{"type", "event"}, {"event", "trigger_intensity"}, {"intensity", static_cast<int>(e.intensity)}};
		case CHIAKI_EVENT_MOTION_RESET:
			return json{{"type", "event"}, {"event", "motion_reset"}};
		default:
			return std::nullopt;
	}
}

} // namespace bridge
