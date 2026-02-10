
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import { 
  Home, 
  MessageSquare, 
  User as UserIcon, 
  Camera, 
  Send, 
  Heart, 
  ChevronLeft,
  Search as SearchIcon,
  Snowflake,
  MessageCircle,
  Plus,
  Inbox,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  ExternalLink
} from 'lucide-react';
import { 
  User, 
  Post, 
  Message, 
  View, 
  formatSnowNumber,
  parseSnowedInID
} from './types';

// Safe initialization of Supabase
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

// Only create client if URL is valid to prevent "Uncaught Error: supabaseUrl is required"
const supabase = (supabaseUrl && supabaseAnonKey) 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : null;

const App: React.FC = () => {
  // If configuration is missing, show a helpful setup screen instead of crashing
  if (!supabase) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-8 bg-blue-50 text-center">
        <div className="glass p-8 rounded-[3rem] shadow-2xl max-w-sm space-y-6">
          <div className="bg-amber-100 p-4 rounded-full w-fit mx-auto text-amber-600">
            <AlertTriangle size={48} />
          </div>
          <h1 className="text-2xl font-black text-slate-800">Connection Required</h1>
          <p className="text-slate-500 text-sm leading-relaxed">
            Snowed In needs to be connected to your Supabase project. Please add the following Environment Variables to your Vercel project:
          </p>
          <div className="bg-slate-100 p-4 rounded-2xl text-left font-mono text-xs space-y-2 text-slate-600">
            <div>SUPABASE_URL</div>
            <div>SUPABASE_ANON_KEY</div>
          </div>
          <a 
            href="https://supabase.com/dashboard" 
            target="_blank" 
            className="flex items-center justify-center gap-2 w-full bg-blue-600 text-white font-bold py-4 rounded-2xl transition active:scale-95"
          >
            Open Supabase Dashboard <ExternalLink size={16} />
          </a>
        </div>
      </div>
    );
  }

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [registeredUsers, setRegisteredUsers] = useState<User[]>([]);
  const [currentView, setCurrentView] = useState<View>('feed');
  const [posts, setPosts] = useState<Post[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [isAuthMode, setIsAuthMode] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Auth States
  const [authName, setAuthName] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [snowedInID, setSnowedInID] = useState('');

  // Post State
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newPostCaption, setNewPostCaption] = useState('');

  // UI States
  const [searchQuery, setSearchQuery] = useState('');
  const [msgInput, setMsgInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Connection Monitoring
  useEffect(() => {
    setIsConnected(navigator.onLine);
    const handleOnline = () => setIsConnected(true);
    const handleOffline = () => setIsConnected(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Fetch Initial Data
  const fetchData = async () => {
    if (!supabase) return;
    setIsRefreshing(true);
    
    // Profiles
    const { data: profiles } = await supabase.from('profiles').select('*');
    if (profiles) {
      setRegisteredUsers(profiles.map(p => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar_url,
        snowNumber: parseSnowedInID(p.snow_number) || { apartment: 0, room: 0, bed: 0 },
        isAdmin: p.is_admin
      })));
    }

    // Posts
    const { data: feedPosts } = await supabase
      .from('posts')
      .select('*, profiles(name, avatar_url, snow_number)')
      .order('timestamp', { ascending: false });
      
    if (feedPosts) {
      setPosts(feedPosts.map(p => ({
        id: p.id.toString(),
        userId: p.user_id,
        userName: (p.profiles as any)?.name || 'Unknown',
        userSnowNumber: (p.profiles as any)?.snow_number || '',
        imageUrl: p.image_url,
        caption: p.caption,
        timestamp: new Date(p.timestamp).getTime(),
        likes: 0,
        comments: []
      })));
    }

    setIsRefreshing(false);
  };

  useEffect(() => {
    if (!supabase) return;
    fetchData();

    const postChannel = supabase.channel('public:posts')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, () => {
        fetchData();
      })
      .subscribe();

    const profileChannel = supabase.channel('public:profiles')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'profiles' }, () => {
        fetchData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(postChannel);
      supabase.removeChannel(profileChannel);
    };
  }, []);

  // Message Syncing
  useEffect(() => {
    if (!currentUser || !activeChatId || !supabase) return;

    const fetchMessages = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .or(`and(sender_id.eq.${currentUser.id},recipient_id.eq.${activeChatId}),and(sender_id.eq.${activeChatId},recipient_id.eq.${currentUser.id})`)
        .order('timestamp', { ascending: true });
      if (data) setMessages(data);
    };

    fetchMessages();

    const msgChannel = supabase.channel(`chat:${currentUser.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const newMsg = payload.new;
        if ((newMsg.sender_id === currentUser.id && newMsg.recipient_id === activeChatId) || 
            (newMsg.sender_id === activeChatId && newMsg.recipient_id === currentUser.id)) {
          setMessages(prev => [...prev, newMsg as any]);
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(msgChannel); };
  }, [currentUser, activeChatId]);

  const handleAuth = async () => {
    if (!supabase) return;
    if (!authName || !authPassword || !snowedInID) return alert('Fill all fields');

    if (snowedInID === '2775N') {
      const admin: User = { id: 'admin', name: authName, avatar: 'https://cdn-icons-png.flaticon.com/512/2530/2530005.png', snowNumber: { apartment: 0, room: 0, bed: 0 }, isAdmin: true };
      setCurrentUser(admin);
      setIsAuthMode(false);
      return;
    }

    const { data: existing } = await supabase.from('profiles').select('*').eq('snow_number', snowedInID).single();

    if (existing) {
      if (existing.password === authPassword) {
        setCurrentUser({
          id: existing.id,
          name: existing.name,
          avatar: existing.avatar_url,
          snowNumber: parseSnowedInID(existing.snow_number)!,
          isAdmin: existing.is_admin
        });
        setIsAuthMode(false);
      } else {
        alert('Invalid password for this Snowed In ID.');
      }
    } else {
      const parsed = parseSnowedInID(snowedInID);
      if (!parsed) return alert('Invalid ID format');
      
      const { data: newUser } = await supabase.from('profiles').insert([{
        name: authName,
        password: authPassword,
        snow_number: snowedInID,
        avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${authName}_${Date.now()}`
      }]).select().single();

      if (newUser) {
        setCurrentUser({
          id: newUser.id,
          name: newUser.name,
          avatar: newUser.avatar_url,
          snowNumber: parsed,
          isAdmin: false
        });
        setIsAuthMode(false);
      } else {
        alert('Registration failed. Try again.');
      }
    }
  };

  const handlePost = async () => {
    if (!newPostImage || !currentUser || currentUser.isAdmin || !supabase) return;
    
    const { error } = await supabase.from('posts').insert([{
      user_id: currentUser.id,
      caption: newPostCaption,
      image_url: newPostImage
    }]);

    if (!error) {
      setNewPostImage(null);
      setNewPostCaption('');
      setCurrentView('feed');
      fetchData();
    }
  };

  const sendMessage = async () => {
    if (!msgInput.trim() || !currentUser || !activeChatId || !supabase) return;

    const { error } = await supabase.from('messages').insert([{
      sender_id: currentUser.id,
      recipient_id: activeChatId,
      text: msgInput
    }]);

    if (!error) setMsgInput('');
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, type: 'post' | 'profile') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = reader.result as string;
      if (type === 'post') setNewPostImage(base64);
      else if (type === 'profile' && currentUser && supabase) {
        await supabase.from('profiles').update({ avatar_url: base64 }).eq('id', currentUser.id);
        setCurrentUser({ ...currentUser, avatar: base64 });
      }
    };
    reader.readAsDataURL(file);
  };

  const myPosts = useMemo(() => posts.filter(p => p.userId === currentUser?.id), [posts, currentUser]);
  const filteredUsers = useMemo(() => registeredUsers.filter(u => u.id !== currentUser?.id && !u.isAdmin && u.name.toLowerCase().includes(searchQuery.toLowerCase())), [registeredUsers, searchQuery, currentUser]);

  if (isAuthMode && !currentUser) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-6 bg-blue-50">
        <div className="w-full max-w-md glass p-8 rounded-[3rem] shadow-2xl text-center space-y-6 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-blue-600"></div>
          <div className="bg-blue-600 p-5 rounded-3xl shadow-lg relative animate-bounce mx-auto w-fit">
            <Snowflake size={48} className="text-white" />
          </div>
          <h1 className="text-4xl font-black text-slate-800 tracking-tighter">Snowed In</h1>
          <p className="text-slate-500 text-sm font-medium">Real-time neighbor connection.</p>
          <div className="space-y-4 text-left">
            <input type="text" value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Full Name" className="w-full p-4 bg-white rounded-2xl border-2 border-slate-100 focus:border-blue-500 focus:outline-none transition-all" />
            <input type="password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="Password" className="w-full p-4 bg-white rounded-2xl border-2 border-slate-100 focus:border-blue-500 focus:outline-none transition-all" />
            <input type="text" maxLength={4} value={snowedInID} onChange={(e) => setSnowedInID(e.target.value)} placeholder="Apt ID (e.g. 1101)" className="w-full p-4 bg-blue-50 rounded-2xl border-2 border-blue-100 focus:border-blue-500 focus:outline-none text-center text-xl font-bold tracking-[0.4em]" />
          </div>
          <button onClick={handleAuth} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-5 rounded-2xl shadow-xl transition active:scale-95">Join Complex</button>
          <div className="flex items-center justify-center gap-2 text-[10px] font-bold text-slate-400">
            {isConnected ? <Wifi size={12} className="text-green-500" /> : <WifiOff size={12} className="text-red-500" />}
            {isConnected ? "SUPABASE CLOUD LIVE" : "OFFLINE"}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto h-screen bg-white relative flex flex-col overflow-hidden shadow-2xl pb-safe">
      <header className="sticky top-0 z-40 glass border-b border-slate-100 px-6 py-4 flex items-center justify-between pt-[calc(1rem+env(safe-area-inset-top))]">
        {['chat-detail', 'search', 'post'].includes(currentView) ? (
          <button onClick={() => setCurrentView(currentView === 'search' || currentView === 'post' ? 'feed' : 'chat-list')} className="p-2 -ml-2 text-slate-600">
            <ChevronLeft size={24} />
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <div className="bg-blue-600 p-1.5 rounded-lg">
              <Snowflake className="text-white" size={18} />
            </div>
            <span className="font-black text-xl tracking-tighter">Snowed In</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <button onClick={fetchData} className={`p-2 rounded-full ${isRefreshing ? 'animate-spin text-blue-600' : 'text-slate-400'}`}>
            <RefreshCw size={20} />
          </button>
          {currentView === 'profile' && <button onClick={() => { setCurrentUser(null); setIsAuthMode(true); }} className="text-xs font-bold text-red-500 bg-red-50 px-3 py-1.5 rounded-full">Logout</button>}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto bg-slate-50/50">
        {currentView === 'feed' && (
          <div className="p-4 space-y-6 pb-24">
            {posts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-slate-400 space-y-4">
                <Inbox size={48} className="opacity-10" />
                <p className="font-bold text-sm">No activity in the complex yet.</p>
              </div>
            ) : (
              posts.map(post => (
                <div key={post.id} className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
                  <div className="p-5 flex items-center gap-3">
                    <img src={post.imageUrl || `https://api.dicebear.com/7.x/initials/svg?seed=${post.userName}`} className="w-10 h-10 rounded-2xl bg-slate-100 object-cover" alt="" />
                    <div>
                      <h3 className="font-bold text-sm text-slate-800">{post.userName}</h3>
                      <p className="text-[9px] text-blue-500 font-bold uppercase tracking-wider">{post.userSnowNumber}</p>
                    </div>
                  </div>
                  <div className="px-3"><img src={post.imageUrl} className="w-full aspect-square object-cover rounded-[2rem]" alt="" /></div>
                  <div className="p-5 space-y-2">
                    <div className="flex items-center gap-4"><Heart size={24} className="text-slate-300" /><MessageCircle size={24} className="text-slate-300" /></div>
                    <p className="text-sm text-slate-700"><span className="font-black mr-2">{post.userName}</span>{post.caption}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {currentView === 'chat-list' && (
          <div className="p-6 space-y-4">
            <h2 className="text-2xl font-black tracking-tighter">Neighbors</h2>
            {registeredUsers.filter(u => u.id !== currentUser?.id).map(user => (
              <button key={user.id} onClick={() => { setActiveChatId(user.id); setCurrentView('chat-detail'); }} className="w-full flex items-center gap-4 p-4 bg-white rounded-[2rem] shadow-sm border border-slate-50">
                <img src={user.avatar} className="w-16 h-16 rounded-3xl bg-slate-100 object-cover" alt="" />
                <div className="text-left">
                  <h3 className="font-bold text-slate-800">{user.name}</h3>
                  <p className="text-xs text-slate-500">Tap to connect</p>
                </div>
              </button>
            ))}
          </div>
        )}

        {currentView === 'chat-detail' && (
          <div className="flex flex-col h-full">
            <div className="flex-1 p-5 space-y-4 overflow-y-auto">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.sender_id === currentUser?.id ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[75%] px-4 py-3 rounded-2xl text-sm font-medium ${m.sender_id === currentUser?.id ? 'bg-blue-600 text-white rounded-tr-none' : 'bg-white text-slate-800 rounded-tl-none border'}`}>
                    {m.text}
                  </div>
                </div>
              ))}
            </div>
            <div className="p-4 bg-white border-t flex gap-3 pb-safe">
              <input value={msgInput} onChange={(e) => setMsgInput(e.target.value)} onKeyPress={(e) => e.key === 'Enter' && sendMessage()} placeholder="Message..." className="flex-1 p-4 bg-slate-50 rounded-2xl text-sm" />
              <button onClick={sendMessage} className="p-4 bg-blue-600 text-white rounded-2xl shadow-lg"><Send size={18} /></button>
            </div>
          </div>
        )}

        {currentView === 'post' && (
          <div className="p-8 space-y-6">
            <h2 className="text-3xl font-black tracking-tighter">Share Moment</h2>
            <div onClick={() => document.getElementById('imageInput')?.click()} className="aspect-square w-full rounded-[3rem] bg-slate-50 border-4 border-dashed border-slate-200 flex items-center justify-center overflow-hidden cursor-pointer">
              {newPostImage ? <img src={newPostImage} className="w-full h-full object-cover" alt="" /> : <Camera size={32} className="text-blue-500" />}
              <input id="imageInput" type="file" className="hidden" accept="image/*" onChange={(e) => handleImageUpload(e, 'post')} />
            </div>
            <textarea value={newPostCaption} onChange={(e) => setNewPostCaption(e.target.value)} placeholder="Caption..." className="w-full p-5 bg-slate-50 border-2 rounded-[2rem] h-32 text-sm" />
            <button onClick={handlePost} disabled={!newPostImage} className={`w-full py-5 rounded-2xl font-black text-lg ${newPostImage ? 'bg-blue-600 text-white shadow-xl' : 'bg-slate-100 text-slate-300'}`}>Share Globally</button>
          </div>
        )}

        {currentView === 'profile' && currentUser && (
          <div className="p-8 space-y-8">
            <div className="flex flex-col items-center gap-5">
              <div onClick={() => fileInputRef.current?.click()} className="w-36 h-36 rounded-[3.5rem] bg-white p-2 shadow-2xl rotate-2 relative group cursor-pointer transition-transform hover:rotate-0">
                <img src={currentUser.avatar} className="w-full h-full rounded-[2.8rem] object-cover" alt="" />
                <input type="file" ref={fileInputRef} className="hidden" onChange={(e) => handleImageUpload(e, 'profile')} />
              </div>
              <div className="text-center">
                <h2 className="text-3xl font-black tracking-tighter">{currentUser.name}</h2>
                <div className="px-4 py-1.5 bg-blue-600 text-white rounded-full text-[10px] font-black uppercase mt-2">{formatSnowNumber(currentUser.snowNumber)}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white p-6 rounded-[2rem] shadow-sm border text-center"><p className="text-2xl font-black">{myPosts.length}</p><p className="text-[9px] font-black text-slate-400 uppercase">Posts</p></div>
              <div className="bg-white p-6 rounded-[2rem] shadow-sm border text-center"><p className="text-2xl font-black">{registeredUsers.length}</p><p className="text-[9px] font-black text-slate-400 uppercase">Neighbors</p></div>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 w-full max-w-md glass border-t border-slate-100 px-6 py-4 flex justify-between items-center z-50 rounded-t-[3rem] shadow-[0_-15px_30px_-5px_rgba(0,0,0,0.03)] pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <button onClick={() => setCurrentView('feed')} className={`flex flex-col items-center gap-1.5 ${currentView === 'feed' ? 'text-blue-600 scale-110' : 'text-slate-300'}`}><Home size={22} fill={currentView === 'feed' ? 'currentColor' : 'none'} /><span className="text-[8px] font-black uppercase">Home</span></button>
        <button onClick={() => setCurrentView('chat-list')} className={`flex flex-col items-center gap-1.5 ${currentView === 'chat-list' || currentView === 'chat-detail' ? 'text-blue-600 scale-110' : 'text-slate-300'}`}><MessageSquare size={22} fill={currentView === 'chat-list' || currentView === 'chat-detail' ? 'currentColor' : 'none'} /><span className="text-[8px] font-black uppercase">Chat</span></button>
        {!currentUser?.isAdmin && <button onClick={() => setCurrentView('post')} className="bg-blue-600 text-white p-4 rounded-3xl -mt-14 shadow-2xl border-8 border-white"><Plus size={24} strokeWidth={4} /></button>}
        <button onClick={() => setCurrentView('search')} className={`flex flex-col items-center gap-1.5 ${currentView === 'search' ? 'text-blue-600 scale-110' : 'text-slate-300'}`}><SearchIcon size={22} /><span className="text-[8px] font-black uppercase">Find</span></button>
        <button onClick={() => setCurrentView('profile')} className={`flex flex-col items-center gap-1.5 ${currentView === 'profile' ? 'text-blue-600 scale-110' : 'text-slate-300'}`}><UserIcon size={22} /><span className="text-[8px] font-black uppercase">Me</span></button>
      </nav>
    </div>
  );
};

export default App;
