"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { readPhoto } from "@/lib/client/photo-file";
import type { PickedPhoto } from "@/lib/client/see";
import type { ImageKind } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

import styles from "./ui.module.css";

export interface PhotoPick {
  photo: PickedPhoto | null;
  error: UiError | null;
  busy: boolean;
  pick: (file: File | undefined) => void;
  /** Hand the photo on. Whoever takes it also lets go of it. */
  keep: () => PickedPhoto | null;
}

/** One photo in a form. It is read and made smaller here, and goes nowhere by itself. */
export function usePhoto(kind: ImageKind): PhotoPick {
  const [state, setState] = useState<Pick<PhotoPick, "photo" | "error" | "busy">>({ photo: null, error: null, busy: false });
  const latest = useRef(0);
  const shown = useRef<string | null>(null);
  const release = () => {
    if (shown.current) URL.revokeObjectURL(shown.current);
    shown.current = null;
  };
  useEffect(
    () => () => {
      // One that is still being read when the form is closed is not kept either.
      latest.current += 1;
      release();
    },
    [],
  );
  return {
    ...state,
    pick: (file) => {
      if (!file) return;
      const turn = (latest.current += 1);
      setState((now) => ({ ...now, busy: true, error: null }));
      void readPhoto(file, kind).then((read) => {
        if (latest.current !== turn) {
          if (read.ok) URL.revokeObjectURL(read.photo.url);
          return;
        }
        release();
        if (read.ok) shown.current = read.photo.url;
        setState(read.ok ? { photo: read.photo, error: null, busy: false } : { photo: null, error: read.error, busy: false });
      });
    },
    keep: () => {
      shown.current = null;
      return state.photo;
    },
  };
}

/** A photo from the camera or the files, picked with a finger, a mouse or the keyboard. */
export function PhotoField({ pick, name, children, alt, missing = false }: { pick: PhotoPick; name: string; children?: ReactNode; alt: string; missing?: boolean }) {
  const id = useId();
  const { photo, error, busy } = pick;
  return (
    <div className={styles.photo}>
      <input
        id={id}
        className="sr"
        type="file"
        accept="image/jpeg,image/png"
        aria-describedby={`${id}-about`}
        aria-invalid={error || missing ? true : undefined}
        onChange={(event) => {
          pick.pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <label htmlFor={id} className={styles.pick} data-has={photo ? "" : undefined}>
        {/* Straight from this device: there is nothing for an image service to do. */}
        {photo ? <img src={photo.url} alt={alt} width={photo.width} height={photo.height} /> : null}
        <span>{busy ? "Opening it" : photo ? "Another photo" : name}</span>
      </label>
      <div id={`${id}-about`} className={styles.how}>
        {error ? (
          <p>
            <strong>{error.title}.</strong> {error.detail}
          </p>
        ) : photo && photo.notes.length > 0 ? (
          photo.notes.map((note) => <p key={note.text}>{note.text}</p>)
        ) : (
          children
        )}
      </div>
    </div>
  );
}
