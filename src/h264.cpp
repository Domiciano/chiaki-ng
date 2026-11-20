// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "h264.hpp"

#include <cstdio>

namespace bridge::h264 {

std::vector<Nal> SplitAnnexB(const uint8_t *buf, size_t size)
{
	std::vector<Nal> nals;
	size_t i = 0;
	size_t start = SIZE_MAX;
	while(i + 2 < size)
	{
		if(buf[i] == 0 && buf[i + 1] == 0 && buf[i + 2] == 1)
		{
			if(start != SIZE_MAX)
			{
				size_t end = i;
				if(end > start && buf[end - 1] == 0)
					end--; // 4-byte start code
				nals.push_back({buf + start, end - start});
			}
			i += 3;
			start = i;
			continue;
		}
		i++;
	}
	if(start != SIZE_MAX && start < size)
		nals.push_back({buf + start, size - start});
	return nals;
}

std::optional<std::string> ProfileLevelId(const Nal &sps)
{
	if(sps.size < 4 || sps.Type() != NAL_SPS)
		return std::nullopt;
	char out[7];
	std::snprintf(out, sizeof(out), "%02x%02x%02x", sps.data[1], sps.data[2], sps.data[3]);
	return std::string(out);
}

static void AppendNal(std::vector<uint8_t> &out, const uint8_t *data, size_t size)
{
	static const uint8_t sc[] = {0, 0, 0, 1};
	out.insert(out.end(), sc, sc + 4);
	out.insert(out.end(), data, data + size);
}

std::vector<uint8_t> ParameterSetCache::Process(const uint8_t *buf, size_t size, bool *keyframe)
{
	auto nals = SplitAnnexB(buf, size);
	bool has_sps = false, has_pps = false, has_idr = false;
	for(const auto &n : nals)
	{
		switch(n.Type())
		{
			case NAL_SPS:
				has_sps = true;
				sps.assign(n.data, n.data + n.size);
				if(!profile_level)
					profile_level = ProfileLevelId(n);
				break;
			case NAL_PPS:
				has_pps = true;
				pps.assign(n.data, n.data + n.size);
				break;
			case NAL_IDR:
				has_idr = true;
				break;
			default:
				break;
		}
	}
	if(keyframe)
		*keyframe = has_idr;
	std::vector<uint8_t> out;
	if(has_idr && (!has_sps || !has_pps) && !sps.empty() && !pps.empty())
	{
		out.reserve(size + sps.size() + pps.size() + 8);
		if(!has_sps)
			AppendNal(out, sps.data(), sps.size());
		if(!has_pps)
			AppendNal(out, pps.data(), pps.size());
	}
	out.insert(out.end(), buf, buf + size);
	return out;
}

} // namespace bridge::h264
