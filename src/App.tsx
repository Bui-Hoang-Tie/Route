import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI } from '@google/genai';
import { Send, Ship, Navigation, Clock, Wind, Anchor, Zap, Leaf, ShieldCheck, Map as MapIcon, AlertTriangle } from 'lucide-react';
import { motion } from 'motion/react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix Leaflet default icon issue in React
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom icons for hazards
const hazardIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-orange.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const trafficIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

// Component to handle map clicks for drawing
function RouteDrawer({ isDrawing, onAddWaypoint, onFinish }: { isDrawing: boolean, onAddWaypoint: (lat: number, lng: number) => void, onFinish: () => void }) {
  const map = useMapEvents({
    click(e) {
      if (isDrawing) {
        onAddWaypoint(e.latlng.lat, e.latlng.lng);
      }
    },
    dblclick(e) {
      if (isDrawing) {
        onFinish();
      }
    }
  });

  useEffect(() => {
    if (isDrawing) {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }
  }, [isDrawing, map]);

  return null;
}

// Initialize Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Constants for coordinates
const HAI_PHONG = { lat: 20.8648, lon: 106.6836, name: 'Hải Phòng' };
const CUA_LO = { lat: 18.8111, lon: 105.7142, name: 'Cửa Lò' };

// Haversine formula to calculate distance in Nautical Miles
function calculateDistanceNM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 3440.065; // Radius of the Earth in nautical miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

const DISTANCE_NM = calculateDistanceNM(HAI_PHONG.lat, HAI_PHONG.lon, CUA_LO.lat, CUA_LO.lon);

export default function App() {
  const [speed, setSpeed] = useState<number | ''>(10);
  const [eta, setEta] = useState<{ hours: number, minutes: number } | null>(null);
  const [routePreference, setRoutePreference] = useState<'fastest' | 'efficient' | 'safest'>('efficient');
  const [mapView, setMapView] = useState<'weather' | 'nautical'>('weather');
  const [waypoints, setWaypoints] = useState<[number, number][]>([
    [HAI_PHONG.lat, HAI_PHONG.lon],
    [CUA_LO.lat, CUA_LO.lon]
  ]);
  const [isDrawing, setIsDrawing] = useState(false);
  
  // Chat state
  const [messages, setMessages] = useState<{ role: 'user' | 'model', text: string }[]>([
    { role: 'model', text: 'Chào thuyền trưởng! Tôi là Trợ lý Hàng hải AI. Tôi có thể giúp ngài phân tích thời tiết, lên kế hoạch tuyến đường từ Hải Phòng đi Cửa Lò, và các vấn đề hàng hải khác. Ngài cần hỗ trợ gì hôm nay?' }
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatSessionRef = useRef<any>(null);

  const totalDistanceNM = waypoints.reduce((acc, curr, idx, arr) => {
    if (idx === 0) return 0;
    const prev = arr[idx - 1];
    return acc + calculateDistanceNM(prev[0], prev[1], curr[0], curr[1]);
  }, 0);

  useEffect(() => {
    if (typeof speed === 'number' && speed > 0 && totalDistanceNM > 0) {
      const timeHours = totalDistanceNM / speed;
      const hours = Math.floor(timeHours);
      const minutes = Math.round((timeHours - hours) * 60);
      setEta({ hours, minutes });
    } else {
      setEta(null);
    }
  }, [speed, totalDistanceNM]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    // Initialize chat session
    chatSessionRef.current = ai.chats.create({
      model: 'gemini-3.1-pro-preview',
      config: {
        systemInstruction: `Bạn là một chuyên gia hàng hải và định tuyến thời tiết (Weather Router) giàu kinh nghiệm. 
Nhiệm vụ của bạn là tư vấn cho thuyền trưởng về tuyến đường biển từ Hải Phòng đến Cửa Lò (Nghệ An).
Hãy đưa ra lời khuyên về an toàn hàng hải, phân tích ảnh hưởng của gió, dòng chảy, sóng biển đến tốc độ và tiêu hao nhiên liệu.
Luôn trả lời bằng tiếng Việt một cách chuyên nghiệp, ngắn gọn và súc tích.`,
      }
    });
  }, []);

  const sendMessageDirectly = async (text: string) => {
    if (!text.trim() || isTyping) return;
    
    setMessages(prev => [...prev, { role: 'user', text }]);
    setIsTyping(true);

    try {
      const responseStream = await chatSessionRef.current.sendMessageStream({ message: text });
      
      setMessages(prev => [...prev, { role: 'model', text: '' }]);
      
      let fullText = '';
      for await (const chunk of responseStream) {
        if (chunk.text) {
          fullText += chunk.text;
          setMessages(prev => {
            const newMessages = [...prev];
            newMessages[newMessages.length - 1].text = fullText;
            return newMessages;
          });
        }
      }
    } catch (error) {
      console.error("Chat error:", error);
      setMessages(prev => [...prev, { role: 'model', text: 'Xin lỗi, hệ thống liên lạc đang gặp sự cố. Vui lòng thử lại sau.' }]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleSendMessage = async () => {
    const userMsg = inputMessage;
    setInputMessage('');
    await sendMessageDirectly(userMsg);
  };

  const requestRouteAnalysis = async () => {
    if (isTyping) return;
    
    const prefText = 
      routePreference === 'fastest' ? 'nhanh nhất (ưu tiên thời gian)' :
      routePreference === 'efficient' ? 'tiết kiệm nhiên liệu nhất (tối ưu vòng quay chân vịt, lợi dụng dòng chảy)' :
      'an toàn nhất (tránh thời tiết xấu, sóng to, khu vực đông đúc)';
      
    const prompt = `Dựa trên điều kiện thời tiết hiện tại, hãy tư vấn cho tôi tuyến đường ${prefText} từ Hải Phòng đi Cửa Lò. Tuyến đường hiện tại có ${waypoints.length} điểm (waypoints), tổng chiều dài ${totalDistanceNM.toFixed(1)} hải lý. Tốc độ dự kiến của tàu là ${speed || 10} knots. Hãy gợi ý các điều chỉnh về hướng đi (heading) và tốc độ (speed) nếu cần.`;
    
    await sendMessageDirectly(prompt);
  };

  return (
    <div className="min-h-screen bg-[#0a0f16] text-slate-200 font-sans flex flex-col">
      {/* Header */}
      <header className="bg-[#111827] border-b border-slate-800 p-4 flex items-center justify-between shadow-md z-10">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 p-2 rounded-lg">
            <Ship className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Hệ Thống Định Tuyến Hàng Hải</h1>
            <p className="text-xs text-slate-400 font-mono">HPG ➔ CUA LO | ETA CALCULATOR</p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-sm font-mono text-slate-400">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
            SYSTEM ONLINE
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-0 overflow-hidden">
        
        {/* Left Panel: Map */}
        <div className="lg:col-span-2 relative border-r border-slate-800 flex flex-col bg-[#05080f]">
          <div className="absolute top-4 left-4 z-[1000] bg-[#111827]/90 backdrop-blur border border-slate-700 p-3 rounded-xl shadow-2xl flex flex-col gap-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-1">
                {mapView === 'weather' ? <Wind className="w-4 h-4 text-blue-400" /> : <MapIcon className="w-4 h-4 text-emerald-400" />}
                {mapView === 'weather' ? 'Bản Đồ Thời Tiết' : 'Hải Đồ & Cảnh Báo'}
              </h2>
              <p className="text-xs text-slate-400">
                {mapView === 'weather' ? 'Dữ liệu cung cấp bởi Windy.com' : 'OpenSeaMap & Dữ liệu giao thông'}
              </p>
            </div>
            
            <div className="flex bg-[#1e293b] rounded-lg p-1">
              <button 
                onClick={() => setMapView('weather')}
                className={`flex-1 text-xs font-bold py-1.5 px-3 rounded-md transition-colors ${mapView === 'weather' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                Thời tiết
              </button>
              <button 
                onClick={() => setMapView('nautical')}
                className={`flex-1 text-xs font-bold py-1.5 px-3 rounded-md transition-colors ${mapView === 'nautical' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                Hải đồ
              </button>
            </div>

            {mapView === 'weather' && (
              <a 
                href={`https://www.windy.com/distance/boat/${waypoints.map(wp => `${wp[0]},${wp[1]}`).join(';')}?19.8,106.2,7`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 flex items-center justify-center gap-2 bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/50 text-blue-400 text-xs font-bold py-2 px-3 rounded-lg transition-colors"
              >
                <Wind className="w-3 h-3" />
                Mở tuyến đường trên Windy.com
              </a>
            )}
            
            {mapView === 'nautical' && (
              <div className="mt-1 flex flex-col gap-2">
                {!isDrawing ? (
                  <button 
                    onClick={() => {
                      setWaypoints([[HAI_PHONG.lat, HAI_PHONG.lon]]);
                      setIsDrawing(true);
                    }}
                    className="flex items-center justify-center gap-2 bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/50 text-emerald-400 text-xs font-bold py-2 px-3 rounded-lg transition-colors"
                  >
                    <MapIcon className="w-3 h-3" />
                    Vẽ lại tuyến đường (Click để vẽ)
                  </button>
                ) : (
                  <div className="flex items-center justify-between bg-orange-600/20 border border-orange-500/50 text-orange-400 text-xs font-bold py-2 px-3 rounded-lg">
                    <span>Đang vẽ... (Nhấp đúp để kết thúc)</span>
                    <button 
                      onClick={() => setIsDrawing(false)}
                      className="bg-orange-600 text-white px-2 py-1 rounded hover:bg-orange-500"
                    >
                      Xong
                    </button>
                  </div>
                )}
                {waypoints.length > 2 && !isDrawing && (
                  <button 
                    onClick={() => setWaypoints([[HAI_PHONG.lat, HAI_PHONG.lon], [CUA_LO.lat, CUA_LO.lon]])}
                    className="text-xs text-slate-400 hover:text-white underline text-center"
                  >
                    Khôi phục tuyến mặc định
                  </button>
                )}
              </div>
            )}
          </div>

          {mapView === 'weather' ? (
            <iframe 
              src="https://embed.windy.com/embed2.html?lat=19.8&lon=106.2&zoom=7&level=surface&overlay=wind&menu=&message=&marker=&calendar=&pressure=&type=map&location=coordinates&detail=&detailLat=19.8&detailLon=106.2&metricWind=kt&metricTemp=%C2%B0C&radarRange=-1" 
              className="w-full h-full min-h-[500px]"
              frameBorder="0"
              title="Windy Map"
            ></iframe>
          ) : (
            <div className="w-full h-full min-h-[500px] z-0">
              <MapContainer 
                center={[19.8, 106.2]} 
                zoom={7} 
                style={{ width: '100%', height: '100%', background: '#0a0f16' }}
                doubleClickZoom={!isDrawing}
              >
                <RouteDrawer 
                  isDrawing={isDrawing} 
                  onAddWaypoint={(lat, lng) => setWaypoints(prev => [...prev, [lat, lng]])} 
                  onFinish={() => setIsDrawing(false)} 
                />
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <TileLayer
                  attribution='&copy; <a href="http://www.openseamap.org">OpenSeaMap</a> contributors'
                  url="https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png"
                />
                
                {/* Route Line */}
                <Polyline 
                  positions={waypoints} 
                  color={isDrawing ? "#f59e0b" : "#3b82f6"} 
                  weight={3} 
                  dashArray={isDrawing ? "5, 5" : "10, 10"}
                />

                {/* Waypoints */}
                {waypoints.map((wp, idx) => (
                  <Marker key={idx} position={[wp[0], wp[1]]}>
                    <Popup>
                      <div className="font-bold">Waypoint {idx + 1}</div>
                      <div className="text-xs text-slate-500">{wp[0].toFixed(4)}, {wp[1].toFixed(4)}</div>
                    </Popup>
                  </Marker>
                ))}

                {/* Hazards & Traffic */}
                <Marker position={[20.65, 106.85]} icon={trafficIcon}>
                  <Popup>
                    <div className="font-bold text-red-600 flex items-center gap-1"><AlertTriangle className="w-4 h-4"/> Mật độ giao thông cao</div>
                    <div className="text-xs text-slate-600 mt-1">Khu vực cửa ngõ cảng Hải Phòng. Nhiều tàu cá và tàu hàng ra vào.</div>
                  </Popup>
                </Marker>
                
                <Marker position={[19.35, 105.95]} icon={hazardIcon}>
                  <Popup>
                    <div className="font-bold text-orange-600 flex items-center gap-1"><AlertTriangle className="w-4 h-4"/> Bãi đá ngầm Hòn Mê</div>
                    <div className="text-xs text-slate-600 mt-1">Khu vực có nhiều bãi đá ngầm và rạn san hô. Khuyến cáo giữ khoảng cách an toàn.</div>
                  </Popup>
                </Marker>

                <Marker position={[19.8, 106.3]} icon={hazardIcon}>
                  <Popup>
                    <div className="font-bold text-orange-600 flex items-center gap-1"><AlertTriangle className="w-4 h-4"/> Khu vực nước nông</div>
                    <div className="text-xs text-slate-600 mt-1">Độ sâu thay đổi bất thường. Chú ý mớn nước của tàu.</div>
                  </Popup>
                </Marker>
              </MapContainer>
            </div>
          )}
        </div>

        {/* Right Panel: Tools & Chat */}
        <div className="flex flex-col h-full bg-[#0a0f16] overflow-y-auto">
          
          {/* ETA Calculator */}
          <div className="p-5 border-b border-slate-800 bg-[#111827]">
            <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-4 uppercase tracking-wider">
              <Clock className="w-4 h-4 text-orange-400" />
              Tính Toán ETA
            </h2>
            
            <div className="grid grid-cols-2 gap-4 mb-4">
              <div className="bg-[#1e293b] p-3 rounded-lg border border-slate-700">
                <div className="text-xs text-slate-400 mb-1 font-mono">TỪ</div>
                <div className="font-semibold text-white text-sm truncate">
                  {waypoints[0][0] === HAI_PHONG.lat && waypoints[0][1] === HAI_PHONG.lon ? 'Hải Phòng' : `Waypoint 1`}
                </div>
                <div className="text-xs text-slate-500 font-mono mt-1">{waypoints[0][0].toFixed(2)}°N, {waypoints[0][1].toFixed(2)}°E</div>
              </div>
              <div className="bg-[#1e293b] p-3 rounded-lg border border-slate-700">
                <div className="text-xs text-slate-400 mb-1 font-mono">ĐẾN</div>
                <div className="font-semibold text-white text-sm truncate">
                  {waypoints[waypoints.length - 1][0] === CUA_LO.lat && waypoints[waypoints.length - 1][1] === CUA_LO.lon ? 'Cửa Lò' : `Waypoint ${waypoints.length}`}
                </div>
                <div className="text-xs text-slate-500 font-mono mt-1">{waypoints[waypoints.length - 1][0].toFixed(2)}°N, {waypoints[waypoints.length - 1][1].toFixed(2)}°E</div>
              </div>
            </div>

            <div className="flex items-center justify-between mb-4 bg-[#0f172a] p-3 rounded-lg border border-slate-800">
              <span className="text-sm text-slate-400">Khoảng cách tuyến:</span>
              <span className="font-mono font-bold text-blue-400">{totalDistanceNM.toFixed(1)} NM</span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1 font-mono">TỐC ĐỘ TÀU (KNOTS)</label>
                <div className="relative">
                  <input 
                    type="number" 
                    value={speed}
                    onChange={(e) => setSpeed(e.target.value ? Number(e.target.value) : '')}
                    className="w-full bg-[#1e293b] border border-slate-600 rounded-lg py-2 px-3 text-white font-mono focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="Nhập tốc độ..."
                    min="1"
                    step="0.1"
                  />
                  <span className="absolute right-3 top-2.5 text-slate-500 font-mono text-sm">kts</span>
                </div>
              </div>

              <div className="bg-blue-900/20 border border-blue-800/50 rounded-lg p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-blue-400/80 mb-1 font-mono">THỜI GIAN DỰ KIẾN (ETA)</div>
                  <div className="text-2xl font-light text-white">
                    {eta ? (
                      <>
                        <span className="font-bold">{eta.hours}</span><span className="text-sm text-slate-400 ml-1 mr-2">giờ</span>
                        <span className="font-bold">{eta.minutes}</span><span className="text-sm text-slate-400 ml-1">phút</span>
                      </>
                    ) : (
                      <span className="text-slate-600">-- : --</span>
                    )}
                  </div>
                </div>
                <Anchor className="w-8 h-8 text-blue-500/30" />
              </div>

              {/* Route Optimization Preferences */}
              <div className="pt-2">
                <label className="block text-xs text-slate-400 mb-2 font-mono">TIÊU CHÍ TỐI ƯU HÓA</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setRoutePreference('fastest')}
                    className={`p-2 rounded-lg border flex flex-col items-center justify-center gap-1.5 transition-colors ${routePreference === 'fastest' ? 'bg-blue-600/20 border-blue-500 text-blue-400' : 'bg-[#1e293b] border-slate-700 text-slate-400 hover:bg-slate-800'}`}
                  >
                    <Zap className="w-4 h-4" />
                    <span className="text-[10px] font-bold uppercase">Nhanh nhất</span>
                  </button>
                  <button
                    onClick={() => setRoutePreference('efficient')}
                    className={`p-2 rounded-lg border flex flex-col items-center justify-center gap-1.5 transition-colors ${routePreference === 'efficient' ? 'bg-green-600/20 border-green-500 text-green-400' : 'bg-[#1e293b] border-slate-700 text-slate-400 hover:bg-slate-800'}`}
                  >
                    <Leaf className="w-4 h-4" />
                    <span className="text-[10px] font-bold uppercase">Tiết kiệm</span>
                  </button>
                  <button
                    onClick={() => setRoutePreference('safest')}
                    className={`p-2 rounded-lg border flex flex-col items-center justify-center gap-1.5 transition-colors ${routePreference === 'safest' ? 'bg-orange-600/20 border-orange-500 text-orange-400' : 'bg-[#1e293b] border-slate-700 text-slate-400 hover:bg-slate-800'}`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span className="text-[10px] font-bold uppercase">An toàn</span>
                  </button>
                </div>
                <button
                  onClick={requestRouteAnalysis}
                  disabled={isTyping}
                  className="w-full mt-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold py-2.5 px-4 rounded-lg border border-slate-700 transition-colors flex items-center justify-center gap-2"
                >
                  <Navigation className="w-4 h-4" />
                  Phân tích tuyến đường
                </button>
              </div>
            </div>
          </div>

          {/* Gemini Chatbot */}
          <div className="flex-1 flex flex-col min-h-[400px]">
            <div className="p-4 border-b border-slate-800 bg-[#111827] flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
                <Navigation className="w-4 h-4 text-emerald-400" />
                Trợ Lý Hàng Hải AI
              </h2>
              <span className="text-[10px] bg-emerald-500/10 text-emerald-400 px-2 py-1 rounded border border-emerald-500/20 font-mono">GEMINI 3.1 PRO</span>
            </div>
            
            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#0a0f16]">
              {messages.map((msg, idx) => (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={idx} 
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    msg.role === 'user' 
                      ? 'bg-blue-600 text-white rounded-br-sm' 
                      : 'bg-[#1e293b] text-slate-200 border border-slate-700 rounded-bl-sm'
                  }`}>
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                  </div>
                </motion.div>
              ))}
              {isTyping && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex justify-start"
                >
                  <div className="bg-[#1e293b] border border-slate-700 rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1">
                    <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                  </div>
                </motion.div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Chat Input */}
            <div className="p-4 bg-[#111827] border-t border-slate-800">
              <form 
                onSubmit={(e) => { e.preventDefault(); handleSendMessage(); }}
                className="relative flex items-center"
              >
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder="Hỏi về thời tiết, dòng chảy, tuyến đường..."
                  className="w-full bg-[#1e293b] border border-slate-600 rounded-full py-3 pl-4 pr-12 text-sm text-white focus:outline-none focus:border-blue-500 transition-colors"
                  disabled={isTyping}
                />
                <button 
                  type="submit"
                  disabled={!inputMessage.trim() || isTyping}
                  className="absolute right-2 p-2 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-full transition-colors"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
