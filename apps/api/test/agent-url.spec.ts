import { directBaseUrl, lanAgentUrl } from '../src/common/agent-url';

describe('agent direct base url', () => {
  it('explicit direct base wins and trims slash', () => {
    expect(directBaseUrl('http://192.168.1.10:2027/', 'ws://10.0.0.2:2027')).toBe('http://192.168.1.10:2027');
  });
  it('derives http base from lan ws url', () => {
    expect(directBaseUrl(null, 'ws://192.168.1.10:2028')).toBe('http://192.168.1.10:2028');
    expect(directBaseUrl(undefined, 'wss://nas.example.com:2028')).toBe('https://nas.example.com:2028');
  });
  it('rejects invalid or non-http direct base', () => {
    expect(directBaseUrl('ws://192.168.1.10:2027')).toBeNull();
    expect(directBaseUrl('not a url')).toBeNull();
    expect(directBaseUrl(null, null)).toBeNull();
  });
  it('derives lan ws url from direct base', () => {
    expect(lanAgentUrl(null, 'http://192.168.1.10:2027')).toBe('ws://192.168.1.10:2027');
    expect(lanAgentUrl('ws://10.0.0.2:2027', 'http://192.168.1.10:2027')).toBe('ws://10.0.0.2:2027');
  });
});
