import { fetchWeather, parseBigDataCloudPlace, parseNominatimPlace } from '../src/personal/weather';

describe('weather reverse place', () => {
  it('BigDataCloud 取城市并去市', () => {
    expect(parseBigDataCloudPlace({ city: '示例市', locality: '示例区', principalSubdivision: '示例省' })).toBe('示例');
    expect(parseBigDataCloudPlace({ locality: '示例区' })).toBe('示例区');
    expect(parseBigDataCloudPlace({})).toBe('');
  });

  it('Nominatim address.city 是区时取 display_name 的市', () => {
    expect(parseNominatimPlace({
      display_name: '示例街道, 示例区, 示例市, 示例省, 中国',
      address: { suburb: '示例街道', city: '示例区', state: '示例省' },
    })).toBe('示例');
    expect(parseNominatimPlace({
      display_name: '南京东路街道, 黄浦区, 上海市, 中国',
      address: { city: '上海市', state: '上海市' },
    })).toBe('上海');
    expect(parseNominatimPlace({ address: { city: 'Tokyo' } })).toBe('Tokyo');
  });

  it('有坐标没地名时后端反查，不再返回「当前位置」', async () => {
    const realFetch = global.fetch;
    global.fetch = jest.fn(async (url: any) => {
      const u = String(url);
      const body = u.includes('bigdatacloud')
        ? { city: '示例市', locality: '示例区', principalSubdivision: '示例省' }
        : { current: { temperature_2m: 7.9, weather_code: 1, wind_speed_10m: 5 },
            daily: { temperature_2m_max: [8.3], temperature_2m_min: [1.6] } };
      return { ok: true, status: 200, json: async () => body } as Response;
    }) as any;
    try {
      const w = await fetchWeather(undefined, 31.3, 120.58, '');
      expect(w.city).toBe('示例');
      expect(w.text).toBe('晴间多云');
      // 旧缓存传「当前位置」也重新反查（命中反查缓存）
      const w2 = await fetchWeather(undefined, 31.3, 120.58, '当前位置');
      expect(w2.city).toBe('示例');
    } finally { global.fetch = realFetch; }
  });
});
