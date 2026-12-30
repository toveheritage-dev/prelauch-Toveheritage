// Inspired by Uiverse.io by Praashoo7 - https://uiverse.io/Praashoo7/angry-starfish-78
// MIT License, Copyright (c) Praashoo7 (Prashant)

import React, { useState } from 'react';
import { useTheme } from '../context/useTheme';
import './ThemeToggleSwitch.css';

interface ThemeToggleSwitchProps {
  className?: string;
}

export const ThemeToggleSwitch: React.FC<ThemeToggleSwitchProps> = ({
  className = '',
}) => {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === 'light';

  const [animDir, setAnimDir] = useState<'to-right' | 'to-left' | null>(null);

  const handleToggle = () => {
    setAnimDir(isLight ? 'to-left' : 'to-right');
    toggleTheme();
  };

  const animClass =
    animDir === 'to-right'
      ? 'anim-to-right'
      : animDir === 'to-left'
        ? 'anim-to-left'
        : '';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isLight}
      aria-label={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
      title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
      onClick={handleToggle}
      className={`th-slimline-switch ${isLight ? 'is-light' : ''} ${animClass} ${className}`.replace(/\s+/g, ' ').trim()}
    >
      <span
        className="th-slimline-bar"
        aria-hidden="true"
        onAnimationEnd={() => setAnimDir(null)}
      />
    </button>
  );
};

export default ThemeToggleSwitch;
