import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hash, MessageSquare, Send, Trash2, User, Users } from 'lucide-react';
import type { ChatMessage, Employee, School } from '../../types/edugap';
import { createTenantRecord, deleteTenantRecord } from '../../services/edugapService';
import { getInitials } from '../../lib/utils';
import { Button, Card, Input, Select } from '../ui/Primitives';

interface ChatRoomModuleProps {
  school: School;
  employees: Employee[];
  messages: ChatMessage[];
  actorUid: string;
  actorEmail: string;
  fixedSenderEmployee?: Employee | null;
  lockIdentity?: boolean;
}

interface ChatParticipant {
  id: string;
  name: string;
  role: string;
  email?: string;
}

const GROUP_CHANNELS = [
  {
    id: 'group:all_staff',
    name: 'All Staff & Teachers Group',
    desc: 'School-wide group conversation for teachers, staff, and administration',
  },
  {
    id: 'group:teachers',
    name: 'Teachers Staff Room',
    desc: 'Academic coordination, lesson planning, exams, and class updates',
  },
  {
    id: 'group:admin',
    name: 'Leadership & Administration',
    desc: 'Proprietor, headteacher, bursar, and departmental coordination',
  },
];

export const ChatRoomModule: React.FC<ChatRoomModuleProps> = ({
  school,
  employees,
  messages,
  actorUid,
  actorEmail,
  fixedSenderEmployee,
  lockIdentity = false,
}) => {
  const participants = useMemo<ChatParticipant[]>(() => {
    const adminId = `admin:${school.ownerUid}`;
    const list: ChatParticipant[] = [
      {
        id: adminId,
        name: school.headteacherName || school.proprietorName || 'School Administrator',
        role: 'School Administrator',
        email: school.email,
      },
    ];
    employees.forEach((emp) => {
      list.push({
        id: emp.id,
        name: emp.fullName,
        role: emp.roleTitle || emp.category,
        email: emp.email,
      });
    });
    return list;
  }, [school.ownerUid, school.headteacherName, school.proprietorName, school.email, employees]);

  const matchedSelf = useMemo(() => {
    if (fixedSenderEmployee) return participants.find((p) => p.id === fixedSenderEmployee.id);
    const byEmail = employees.find(
      (e) => e.email && e.email.trim().toLowerCase() === actorEmail.trim().toLowerCase()
    );
    if (byEmail) return participants.find((p) => p.id === byEmail.id);
    return participants[0];
  }, [fixedSenderEmployee, employees, actorEmail, participants]);

  const [senderParticipantId, setSenderParticipantId] = useState(
    matchedSelf?.id || `admin:${school.ownerUid}`
  );

  useEffect(() => {
    if (fixedSenderEmployee) {
      setSenderParticipantId(fixedSenderEmployee.id);
    } else if (matchedSelf) {
      setSenderParticipantId(matchedSelf.id);
    }
  }, [fixedSenderEmployee, matchedSelf]);

  const currentSender =
    participants.find((p) => p.id === senderParticipantId) ||
    matchedSelf || {
      id: `user:${actorUid}`,
      name: actorEmail.split('@')[0] || 'Staff Member',
      role: 'Staff',
    };

  const [chatMode, setChatMode] = useState<'group' | 'direct'>('group');
  const [selectedGroupId, setSelectedGroupId] = useState(GROUP_CHANNELS[0].id);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>('');
  const [searchPeople, setSearchPeople] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);

  const otherParticipants = useMemo(
    () => participants.filter((p) => p.id !== currentSender.id),
    [participants, currentSender.id]
  );

  useEffect(() => {
    if (!selectedRecipientId && otherParticipants.length > 0) {
      setSelectedRecipientId(otherParticipants[0].id);
    } else if (
      selectedRecipientId &&
      !otherParticipants.some((p) => p.id === selectedRecipientId) &&
      otherParticipants.length > 0
    ) {
      setSelectedRecipientId(otherParticipants[0].id);
    }
  }, [otherParticipants, selectedRecipientId]);

  const activeRecipient = otherParticipants.find((p) => p.id === selectedRecipientId) || otherParticipants[0];
  const activeGroup = GROUP_CHANNELS.find((g) => g.id === selectedGroupId) || GROUP_CHANNELS[0];

  const activeChannelId = useMemo(() => {
    if (chatMode === 'group') return activeGroup.id;
    if (!activeRecipient) return '';
    return `dm:${[currentSender.id, activeRecipient.id].sort().join('__')}`;
  }, [chatMode, activeGroup.id, activeRecipient, currentSender.id]);

  const channelMessages = useMemo(() => {
    if (!activeChannelId) return [];
    return messages
      .filter((m) => m.channelId === activeChannelId)
      .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  }, [messages, activeChannelId]);

  const filteredDirectory = useMemo(() => {
    const q = searchPeople.trim().toLowerCase();
    if (!q) return otherParticipants;
    return otherParticipants.filter(
      (p) => p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)
    );
  }, [otherParticipants, searchPeople]);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [channelMessages.length, activeChannelId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftText.trim();
    if (!text || !activeChannelId) return;
    setSending(true);
    try {
      await createTenantRecord(school.id, 'chatMessages', {
        channelType: chatMode,
        channelId: activeChannelId,
        channelName:
          chatMode === 'group'
            ? activeGroup.name
            : `${currentSender.name} ↔ ${activeRecipient?.name || 'Staff'}`,
        senderUid: actorUid,
        senderParticipantId: currentSender.id,
        senderName: currentSender.name,
        senderRole: currentSender.role,
        ...(chatMode === 'direct' && activeRecipient
          ? {
              recipientParticipantId: activeRecipient.id,
              recipientName: activeRecipient.name,
              recipientRole: activeRecipient.role,
            }
          : {}),
        text,
      });
      setDraftText('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold">School Communication Chat Room</h2>
          <p className="text-xs text-slate-500">
            Select a specific teacher, staff member, or administrator for direct messaging, or communicate in a group channel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!lockIdentity && !fixedSenderEmployee && participants.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 whitespace-nowrap">Chatting as:</span>
              <Select
                className="w-52 h-9 text-xs"
                value={currentSender.id}
                onChange={(e) => setSenderParticipantId(e.target.value)}
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setChatMode('group')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                chatMode === 'group'
                  ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Group Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setChatMode('direct')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                chatMode === 'direct'
                  ? 'bg-white text-emerald-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>Direct Message</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Sidebar: Group Channels & People Selector */}
        <Card className="lg:col-span-4 p-4 space-y-5 flex flex-col">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500">Group Channels</p>
            <div className="space-y-1.5">
              {GROUP_CHANNELS.map((grp) => {
                const active = chatMode === 'group' && selectedGroupId === grp.id;
                const count = messages.filter((m) => m.channelId === grp.id).length;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => {
                      setChatMode('group');
                      setSelectedGroupId(grp.id);
                    }}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-emerald-800 bg-emerald-900 text-white dark:border-emerald-600 dark:bg-emerald-800'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                      <span className="flex items-center gap-1.5 truncate">
                        <Hash className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{grp.name}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums opacity-80">{count}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800 space-y-2.5 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500">Select Person (Direct Message)</p>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">{otherParticipants.length}</span>
            </div>
            <Input
              placeholder="Find teacher or admin..."
              className="h-8 text-xs"
              value={searchPeople}
              onChange={(e) => setSearchPeople(e.target.value)}
            />
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {filteredDirectory.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No other staff or teachers registered yet. Add teachers in HR &amp; Payroll to message them individually.
                </p>
              ) : (
                filteredDirectory.map((person) => {
                  const dmId = `dm:${[currentSender.id, person.id].sort().join('__')}`;
                  const active = chatMode === 'direct' && activeRecipient?.id === person.id;
                  const msgCount = messages.filter((m) => m.channelId === dmId).length;
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => {
                        setChatMode('direct');
                        setSelectedRecipientId(person.id);
                      }}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-800 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {getInitials(person.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{person.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">{person.role}</div>
                        </div>
                      </div>
                      {msgCount > 0 && (
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">{msgCount}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </Card>

        {/* Right Panel: Conversation Window */}
        <Card className="lg:col-span-8 flex flex-col min-h-[520px] overflow-hidden">
          {/* Active Room Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {chatMode === 'group' ? (
                  <Users className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
                ) : (
                  <User className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
                )}
                <h3 className="text-sm font-bold truncate">
                  {chatMode === 'group'
                    ? activeGroup.name
                    : activeRecipient
                      ? `${activeRecipient.name} (${activeRecipient.role})`
                      : 'Select a Recipient'}
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {chatMode === 'group'
                  ? activeGroup.desc
                  : activeRecipient
                    ? `Private 1-on-1 message thread between ${currentSender.name} and ${activeRecipient.name}`
                    : 'Choose a teacher, staff member, or School Administrator to message directly'}
              </p>
            </div>

            {chatMode === 'direct' && otherParticipants.length > 0 && (
              <Select
                className="w-56 h-8 text-xs"
                value={activeRecipient?.id || ''}
                onChange={(e) => setSelectedRecipientId(e.target.value)}
              >
                {otherParticipants.map((p) => (
                  <option key={p.id} value={p.id}>
                    To: {p.name} ({p.role})
                  </option>
                ))}
              </Select>
            )}
          </div>

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
            {channelMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-2">
                <MessageSquare className="h-8 w-8 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  No messages here yet
                </p>
                <p className="text-xs text-slate-500 max-w-sm">
                  {chatMode === 'group'
                    ? `Start the conversation in ${activeGroup.name}.`
                    : activeRecipient
                      ? `Send a direct message to ${activeRecipient.name}.`
                      : 'Select a recipient from the left directory or switch to Group Chat.'}
                </p>
              </div>
            ) : (
              channelMessages.map((msg) => {
                const isMine = msg.senderParticipantId === currentSender.id;
                const timeLabel = msg.createdAt
                  ? new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : '';
                return (
                  <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[78%] rounded-xl px-4 py-2.5 text-xs space-y-1 ${
                        isMine
                          ? 'bg-emerald-900 text-white dark:bg-emerald-800'
                          : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[11px] opacity-80">
                        <span className="font-semibold">
                          {msg.senderName} · {msg.senderRole}
                        </span>
                        <span className="font-mono tabular-nums">{timeLabel}</span>
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                      {(isMine || msg.senderUid === actorUid) && (
                        <div className="flex justify-end pt-0.5">
                          <button
                            type="button"
                            onClick={() => deleteTenantRecord(school.id, 'chatMessages', msg.id)}
                            className="inline-flex items-center gap-1 text-[10px] opacity-70 hover:opacity-100 cursor-pointer"
                            title="Delete message"
                          >
                            <Trash2 className="h-3 w-3" /> Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={feedEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <Input
              placeholder={
                chatMode === 'group'
                  ? `Message ${activeGroup.name} as ${currentSender.name}...`
                  : activeRecipient
                    ? `Send direct message to ${activeRecipient.name}...`
                    : 'Select a recipient first...'
              }
              disabled={!activeChannelId || sending}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
            <Button
              type="submit"
              disabled={!draftText.trim() || !activeChannelId || sending}
              className="whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Sending...' : 'Send'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
};
