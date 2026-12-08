import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dialogStyles from './CloseDialog.module.css';
import styles from './RowActionsMenu.module.css';

export type RowMenuItem = {
  id: string;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  reason?: string;
  onSelect: () => void;
};

type MenuEntry = RowMenuItem | 'separator';

function menuItems(menu: HTMLElement | null): HTMLButtonElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
}

/** Одна кнопка «⋯» вместо ряда действий в строке кабинета администратора. */
export function RowActionsMenu({ items }: { items: MenuEntry[] }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number; width: number } | null>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = btnRef.current;
      const menu = menuRef.current;
      if (!button || !menu) return;
      const rect = button.getBoundingClientRect();
      const width = Math.min(280, window.innerWidth - 16);
      const bottomReserve = window.innerWidth <= 640 ? 80 : 8;
      const spaceBelow = window.innerHeight - rect.bottom - bottomReserve;
      const spaceAbove = rect.top - 8;
      const contentHeight = menu.scrollHeight;
      const openUp = spaceBelow < Math.min(contentHeight, 220) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, (openUp ? spaceAbove : spaceBelow) - 4);
      const height = Math.min(contentHeight, maxHeight);
      let top = openUp ? rect.top - height - 4 : rect.bottom + 4;
      if (top < 8) top = 8;
      let left = rect.right - width;
      if (left < 8) left = 8;
      if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
      setPos((prev) => {
        if (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight && prev.width === width) return prev;
        return { top, left, maxHeight, width };
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    menuItems(menu)[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
        return;
      }
      if (event.key === 'Tab') {
        setOpen(false);
        return;
      }
      const list = menuItems(menuRef.current);
      if (!list.length) return;
      const index = list.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        list[(index + 1 + list.length) % list.length]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        list[(index - 1 + list.length) % list.length]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        list[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        list[list.length - 1]?.focus();
      }
    }
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  function choose(item: RowMenuItem) {
    if (item.disabled) return;
    setOpen(false);
    item.onSelect();
  }

  return (
    <div className={styles.wrap} data-row-menu="">
      <button
        ref={btnRef}
        type="button"
        className={styles.trigger}
        aria-label="Действия"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        ⋯
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label="Действия"
              className={styles.menu}
              style={
                pos
                  ? { top: pos.top, left: pos.left, maxHeight: pos.maxHeight, width: pos.width }
                  : { top: 8, left: 8, width: Math.min(280, window.innerWidth - 16) }
              }
            >
              {items.map((item, index) =>
                item === 'separator' ? (
                  <div key={`sep-${index}`} className={styles.sep} role="separator" />
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={item.danger ? styles.danger : styles.item}
                    aria-disabled={item.disabled || undefined}
                    onClick={() => choose(item)}
                  >
                    <span>{item.label}</span>
                    {item.hint ? <span className={styles.hint}>{item.hint}</span> : null}
                    {item.disabled && item.reason ? <span className={styles.reason}>{item.reason}</span> : null}
                  </button>
                ),
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** Подтверждение удаления: это навсегда. Если вход можно отключить — предлагаем это вместо удаления. */
export function DeleteForeverDialog({
  lead,
  offerDisable,
  onDelete,
  onDisable,
  onClose,
}: {
  lead: string;
  offerDisable?: boolean;
  onDelete: () => void;
  onDisable?: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className={dialogStyles.backdrop} role="presentation" onClick={onClose}>
      <div
        className={dialogStyles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>Удалить навсегда?</h2>
        <p className={dialogStyles.lead}>{lead}</p>
        {offerDisable ? (
          <p className={dialogStyles.lead}>Можно вместо этого отключить вход: данные сохранятся, доступ можно вернуть.</p>
        ) : null}
        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.cancel} onClick={onClose}>
            Отмена
          </button>
          {offerDisable && onDisable ? (
            <button type="button" className={dialogStyles.cancel} onClick={onDisable}>
              Отключить вход
            </button>
          ) : null}
          <button type="button" className={styles.dangerBtn} onClick={onDelete}>
            Удалить навсегда
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Тот же вид, что у удаления: отключение и включение входа без системного окна. */
export function AccessDialog({
  enable,
  lead,
  onConfirm,
  onClose,
}: {
  enable?: boolean;
  lead: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const title = enable ? 'Включить вход?' : 'Отключить вход?';
  return createPortal(
    <div className={dialogStyles.backdrop} role="presentation" onClick={onClose}>
      <div
        className={dialogStyles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p className={dialogStyles.lead}>{lead}</p>
        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.cancel} onClick={onClose}>
            Отмена
          </button>
          <button type="button" className={enable ? dialogStyles.cancel : styles.dangerBtn} onClick={onConfirm}>
            {enable ? 'Включить вход' : 'Отключить вход'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
