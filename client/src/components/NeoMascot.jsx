import { useEffect, useMemo, useState } from 'react';

/**
 * Lively, theme-adaptive full-body animated robot mascot for Neo:
 * - Greets for 3s, then gently swings & naps on a hanging swing until hovered or typed to
 * - Wakes up immediately on hover or dances happily when the user starts typing
 */
export default function NeoMascot({
  mood = 'idle', // 'idle' | 'typing' | 'investigating' | 'speaking' | 'error'
  statusText = '',
  size = 'lg', // 'lg' | 'sm'
  showBubble = true,
  theme = 'light',
}) {
  const [isAsleep, setIsAsleep] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    if (mood !== 'idle' || isHovered) {
      setIsAsleep(false);
      return;
    }
    const timer = setTimeout(() => setIsAsleep(true), 3000);
    return () => clearTimeout(timer);
  }, [mood, isHovered]);

  const activeState = mood === 'idle' ? (isAsleep ? 'sleepy' : 'hello') : mood;

  const bubbleText = useMemo(() => {
    if (activeState === 'error') return 'Uh-oh! Hit a snag — wanna try again?';
    if (activeState === 'investigating') return statusText || 'Zooming through the evidence!';
    if (activeState === 'speaking') return 'Aha!! Putting the verified proof together!';
    if (activeState === 'typing') return 'Yay!! Ask away — I’m ready!';
    if (activeState === 'sleepy') return 'Ask me something fast before I fall asleep!!';
    return 'Hello! I’m Neo — ask me anything about MWI!';
  }, [activeState, statusText]);

  const width = size === 'sm' ? 48 : 118;
  const height = size === 'sm' ? 52 : 126;

  const isLight = theme === 'light';
  const palette = isLight
    ? {
        headFill: '#FFFFFF',
        headStroke: '#71717A',
        torsoFill: '#F4F4F5',
        torsoStroke: '#71717A',
        visorFill: '#18181B',
        visorStroke: '#3F3F46',
        limbStroke: '#52525B',
        limbFill: '#E4E4E7',
        handFill: '#3F3F46',
        bootFill: '#27272A',
        ropeStroke: '#A8A29E',
        seatFill: '#D97706',
        seatStroke: '#92400E',
        shadowOpacity: 0.18,
      }
    : {
        headFill: '#292520',
        headStroke: '#6B6054',
        torsoFill: '#211E1A',
        torsoStroke: '#4D453C',
        visorFill: '#12100E',
        visorStroke: '#3D3730',
        limbStroke: '#6B6054',
        limbFill: '#2F2A24',
        handFill: '#4D453C',
        bootFill: '#4D453C',
        ropeStroke: '#786857',
        seatFill: '#B45309',
        seatStroke: '#F59E0B',
        shadowOpacity: 0.5,
      };

  const accentColor =
    activeState === 'error'
      ? '#FB7185'
      : activeState === 'sleepy'
        ? '#94A3B8'
        : activeState === 'investigating' || activeState === 'speaking'
          ? '#10B981'
          : isLight
            ? '#D97706'
            : '#FBBF24';

  const eyeColor =
    activeState === 'error'
      ? '#FB7185'
      : activeState === 'sleepy'
        ? '#CBD5E1'
        : activeState === 'investigating' || activeState === 'speaking'
          ? '#34D399'
          : '#FBBF24';

  const bodyAnimClass =
    activeState === 'typing'
      ? 'neo-dance'
      : activeState === 'sleepy'
        ? 'neo-swing'
        : activeState === 'investigating' || activeState === 'speaking'
          ? 'neo-excited'
          : 'neo-groove';

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`inline-flex items-center cursor-pointer ${size === 'sm' ? 'gap-2.5' : 'gap-4'}`}
    >
      <div className="shrink-0 select-none" style={{ width, height }}>
        <svg
          viewBox="0 0 96 106"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full drop-shadow-sm overflow-visible"
        >
          {/* Ground floor shadow */}
          <ellipse cx="48" cy="99" rx="22" ry="3.5" fill="#000000" opacity={palette.shadowOpacity} />

          {/* Happy floating music notes when dancing */}
          {activeState === 'typing' && (
            <g className="neo-note" fill={accentColor} fontSize="12" fontWeight="bold">
              <text x="6" y="24">♪</text>
              <text x="82" y="20">♫</text>
            </g>
          )}

          {/* Floating Zzz when swinging & sleeping */}
          {activeState === 'sleepy' && (
            <g className="neo-zzz" fill="#94A3B8" fontWeight="bold" fontFamily="monospace">
              <text x="76" y="20" fontSize="10">z</text>
              <text x="84" y="11" fontSize="13">Z</text>
            </g>
          )}

          {/* Animated body (or swinging Neo + swing set when sleepy) */}
          <g className={bodyAnimClass}>
            {/* Swing ropes + wooden seat when sleepy */}
            {activeState === 'sleepy' && (
              <g>
                <line x1="23" y1="-8" x2="23" y2="75" stroke={palette.ropeStroke} strokeWidth="2.2" strokeLinecap="round" />
                <line x1="73" y1="-8" x2="73" y2="75" stroke={palette.ropeStroke} strokeWidth="2.2" strokeLinecap="round" />
                <rect
                  x="17"
                  y="73"
                  width="62"
                  height="6"
                  rx="3"
                  fill={palette.seatFill}
                  stroke={palette.seatStroke}
                  strokeWidth="1.2"
                />
              </g>
            )}

            {/* Left leg + boot (dangling gently on swing when sleepy) */}
            <g>
              <rect
                x="35"
                y={activeState === 'sleepy' ? 78 : 76}
                width="8"
                height={activeState === 'sleepy' ? 11 : 15}
                rx="3"
                fill={palette.limbFill}
                stroke={palette.limbStroke}
                strokeWidth="1.5"
              />
              <rect
                x="32"
                y={activeState === 'sleepy' ? 87 : 89}
                width="13"
                height="7"
                rx="3.5"
                fill={palette.bootFill}
                stroke={palette.limbStroke}
                strokeWidth="1.2"
              />
            </g>

            {/* Right leg + boot */}
            <g>
              <rect
                x="53"
                y={activeState === 'sleepy' ? 78 : 76}
                width="8"
                height={activeState === 'sleepy' ? 11 : 15}
                rx="3"
                fill={palette.limbFill}
                stroke={palette.limbStroke}
                strokeWidth="1.5"
              />
              <rect
                x="51"
                y={activeState === 'sleepy' ? 87 : 89}
                width="13"
                height="7"
                rx="3.5"
                fill={palette.bootFill}
                stroke={palette.limbStroke}
                strokeWidth="1.2"
              />
            </g>

            {/* Torso */}
            <rect
              x="28"
              y="54"
              width="40"
              height="22"
              rx="10"
              fill={palette.torsoFill}
              stroke={palette.torsoStroke}
              strokeWidth="1.8"
            />
            <circle cx="48" cy="65" r="4" fill={accentColor} />

            {/* Left arm (holding left swing rope when sleepy) */}
            <g className={activeState === 'typing' ? 'neo-dance-arm' : activeState === 'sleepy' ? '' : 'neo-wave-up'}>
              <path
                d={activeState === 'sleepy' ? 'M29 61 Q23 56 23 48' : 'M29 61 Q17 55 15 42'}
                stroke={palette.limbStroke}
                strokeWidth="7"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={activeState === 'sleepy' ? 'M29 61 Q23 56 23 48' : 'M29 61 Q17 55 15 42'}
                stroke={palette.limbFill}
                strokeWidth="4.2"
                strokeLinecap="round"
                fill="none"
              />
              <circle
                cx={activeState === 'sleepy' ? 23 : 15}
                cy={activeState === 'sleepy' ? 47 : 40}
                r="4.5"
                fill={palette.handFill}
                stroke={palette.limbStroke}
                strokeWidth="1.2"
              />
            </g>

            {/* Right arm (holding right swing rope when sleepy) */}
            <g className={activeState === 'typing' ? 'neo-dance-arm-r' : activeState === 'sleepy' ? '' : 'neo-arm-bounce'}>
              <path
                d={
                  activeState === 'typing'
                    ? 'M67 61 Q79 55 81 42'
                    : activeState === 'sleepy'
                      ? 'M67 61 Q73 56 73 48'
                      : 'M67 61 Q77 65 79 74'
                }
                stroke={palette.limbStroke}
                strokeWidth="7"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={
                  activeState === 'typing'
                    ? 'M67 61 Q79 55 81 42'
                    : activeState === 'sleepy'
                      ? 'M67 61 Q73 56 73 48'
                      : 'M67 61 Q77 65 79 74'
                }
                stroke={palette.limbFill}
                strokeWidth="4.2"
                strokeLinecap="round"
                fill="none"
              />
              <circle
                cx={activeState === 'typing' ? 81 : activeState === 'sleepy' ? 73 : 79.5}
                cy={activeState === 'typing' ? 40 : activeState === 'sleepy' ? 47 : 75.5}
                r="4.5"
                fill={palette.handFill}
                stroke={palette.limbStroke}
                strokeWidth="1.2"
              />
            </g>

            {/* Neck */}
            <rect x="42" y="51" width="12" height="6" rx="2" fill={palette.limbStroke} />

            {/* Head + Antenna */}
            <g className="neo-head">
              <g className="neo-antenna">
                <path d="M48 14 Q51 8 48 3" stroke={palette.limbStroke} strokeWidth="2.5" strokeLinecap="round" fill="none" />
                <circle
                  cx="48"
                  cy="2.5"
                  r="4"
                  fill={accentColor}
                  className={activeState === 'investigating' || activeState === 'typing' ? 'animate-pulse' : ''}
                />
              </g>

              <rect
                x="19"
                y="13"
                width="58"
                height="42"
                rx="17"
                fill={palette.headFill}
                stroke={palette.headStroke}
                strokeWidth="2"
              />

              <rect
                x="26"
                y="20"
                width="44"
                height="29"
                rx="11"
                fill={palette.visorFill}
                stroke={palette.visorStroke}
                strokeWidth="1.5"
              />

              {activeState !== 'error' && (
                <>
                  <circle cx="31.5" cy="40" r="2.6" fill="#F59E0B" opacity="0.45" />
                  <circle cx="64.5" cy="40" r="2.6" fill="#F59E0B" opacity="0.45" />
                </>
              )}

              {/* Eyes */}
              {activeState === 'error' ? (
                <g stroke="#FB7185" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="34" y1="29" x2="40" y2="35" />
                  <line x1="40" y1="29" x2="34" y2="35" />
                  <line x1="56" y1="29" x2="62" y2="35" />
                  <line x1="62" y1="29" x2="56" y2="35" />
                </g>
              ) : activeState === 'typing' || activeState === 'speaking' ? (
                <g stroke={eyeColor} strokeWidth="2.6" strokeLinecap="round" fill="none">
                  <path d="M33 33 Q37 27 41 33" />
                  <path d="M55 33 Q59 27 63 33" />
                </g>
              ) : activeState === 'sleepy' ? (
                <g stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round" fill="none">
                  <path d="M33 31 Q37 35 41 31" />
                  <path d="M55 31 Q59 35 63 31" />
                </g>
              ) : (
                <g className="neo-blink" transform={activeState === 'investigating' ? 'translate(2, 0)' : ''}>
                  <rect x="33.5" y="27.5" width="7" height="7" rx="3.5" fill={eyeColor} />
                  <rect x="55.5" y="27.5" width="7" height="7" rx="3.5" fill={eyeColor} />
                  <circle cx="35.8" cy="29.8" r="1.3" fill="#FEF3C7" />
                  <circle cx="57.8" cy="29.8" r="1.3" fill="#FEF3C7" />
                </g>
              )}

              {/* Mouth */}
              {activeState === 'speaking' ? (
                <rect x="43" y="39" width="10" height="5" rx="2.5" fill="#34D399" className="neo-talk" />
              ) : activeState === 'investigating' ? (
                <circle cx="48" cy="41.5" r="2.3" fill="#34D399" />
              ) : activeState === 'sleepy' ? (
                <ellipse cx="48" cy="41.5" rx="3" ry="3.5" fill="#94A3B8" opacity="0.85" />
              ) : activeState === 'error' ? (
                <path d="M42 43 Q48 39 54 43" stroke="#FB7185" strokeWidth="2.2" strokeLinecap="round" fill="none" />
              ) : activeState === 'typing' ? (
                <path d="M41 39 Q48 47 55 39 Z" fill="#FBBF24" />
              ) : (
                <path d="M43 40 Q48 45 53 40" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" fill="none" />
              )}
            </g>
          </g>
        </svg>
      </div>

      {showBubble && (
        <div
          className={`rounded-2xl border bg-white dark:bg-[#1F1D19] shadow-sm transition-colors ${
            activeState === 'sleepy'
              ? 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
              : activeState === 'typing'
                ? 'border-amber-400 dark:border-amber-700/60 text-amber-900 dark:text-amber-100 font-medium'
                : 'border-zinc-300/90 dark:border-[#302C26] text-zinc-800 dark:text-[#EAE4DC]'
          } ${size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-5 py-3 text-base'}`}
        >
          {bubbleText}
        </div>
      )}
    </div>
  );
}
