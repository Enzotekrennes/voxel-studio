/**
 * "Nouvelle scène" dialog: scene name, grid size per axis (1 to 256, 32 by default)
 * with 32³, 64³ and 128³ presets; creates an empty scene with the default palette and
 * opens it in the editing store. Exposes `NewSceneDialog`. Nothing is created while a
 * size is invalid. When the scene being edited has changes not saved in a file, a
 * warning says so and offers to save first; "Créer la scène" then confirms the loss.
 */
import { useId, useState, type SyntheticEvent } from 'react';

import { Button, Dialog, Icon, NumberField, TextField, toast } from '../../components/ui';
import { editingStore } from '../editing';
import {
  DEFAULT_SCENE_NAME,
  MAX_SCENE_NAME_LENGTH,
  MAX_SCENE_SIZE,
  MIN_SCENE_SIZE,
  createScene,
} from '../scene';

import { DEFAULT_SCENE_SIZE, checkAxisSize } from './scene-size';

/** Props of {@link NewSceneDialog}. */
export interface NewSceneDialogProps {
  /** Whether the dialog is shown. Its fields are reset each time it opens. */
  readonly open: boolean;
  /** Closes the dialog (Annuler, Escape, or after the scene was created). */
  readonly onClose: () => void;
  /**
   * Whether the scene being edited has changes not saved in a file; shows the warning
   * that creating a scene replaces it.
   */
  readonly unsavedChanges?: boolean;
  /**
   * Saves the scene being edited in a file, from the "Enregistrer d'abord" button of
   * the warning. The button is absent without this handler.
   */
  readonly onSaveFirst?: () => void;
}

type Axis = 'x' | 'y' | 'z';

/** Text and readability of one size field. */
interface AxisInput {
  readonly text: string;
  readonly unreadable: boolean;
}

/** Size fields of the dialog, one per axis, with their labels (Y is the height). */
const AXES: readonly { readonly axis: Axis; readonly label: string }[] = [
  { axis: 'x', label: 'Largeur (X)' },
  { axis: 'y', label: 'Hauteur (Y)' },
  { axis: 'z', label: 'Profondeur (Z)' },
];

/** Cube sizes offered as one-click presets. */
const PRESETS: readonly number[] = [32, 64, 128];

/** Fields filled with a cube of the given side. */
function cubeInputs(side: number): Readonly<Record<Axis, AxisInput>> {
  const input = { text: String(side), unreadable: false };
  return { x: input, y: input, z: input };
}

/** Form of the dialog; mounted only while the dialog is open, so it starts fresh. */
function NewSceneForm({
  onClose,
  unsavedChanges = false,
  onSaveFirst,
}: Omit<NewSceneDialogProps, 'open'>) {
  const [name, setName] = useState(DEFAULT_SCENE_NAME);
  const [inputs, setInputs] = useState(() => cubeInputs(DEFAULT_SCENE_SIZE));
  const helpId = useId();
  const checks = {
    x: checkAxisSize(inputs.x.text, inputs.x.unreadable),
    y: checkAxisSize(inputs.y.text, inputs.y.unreadable),
    z: checkAxisSize(inputs.z.text, inputs.z.unreadable),
  };
  const valid = checks.x.ok && checks.y.ok && checks.z.ok;

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!checks.x.ok || !checks.y.ok || !checks.z.ok) return;
    const size = { x: checks.x.value, y: checks.y.value, z: checks.z.value };
    try {
      editingStore.getState().openScene(createScene(size, name));
    } catch (error) {
      // The fields were checked against the same limits; reaching this is a bug.
      console.error('Creating the new scene failed.', size, error);
      toast.error(
        "La scène n'a pas pu être créée. Vérifiez les tailles puis réessayez ; si le problème persiste, rechargez la page.",
      );
      return;
    }
    onClose();
    toast.info(
      `Nouvelle scène de ${String(size.x)} × ${String(size.y)} × ${String(size.z)} voxels.`,
    );
  };

  return (
    // noValidate: errors are worded and shown by the fields, not by browser bubbles.
    <form className="new-scene" noValidate onSubmit={onSubmit}>
      {unsavedChanges ? (
        <div className="new-scene__warning" role="alert">
          <Icon name="warning" />
          <p className="new-scene__warning-text">
            La scène actuelle n&apos;est pas enregistrée dans un fichier. Créer une
            nouvelle scène la remplacera.
          </p>
          {onSaveFirst === undefined ? null : (
            <Button
              label="Enregistrer d'abord"
              variant="secondary"
              onClick={onSaveFirst}
            />
          )}
        </div>
      ) : null}
      <TextField
        label="Nom"
        value={name}
        maxLength={MAX_SCENE_NAME_LENGTH}
        help="Sert aussi de nom au fichier enregistré. Vide : « Scène sans titre »."
        onChange={setName}
      />
      <fieldset className="new-scene__size" aria-describedby={helpId}>
        <legend className="new-scene__legend">Taille de la grille, en voxels</legend>
        <div className="new-scene__axes">
          {AXES.map(({ axis, label }) => {
            const check = checks[axis];
            return (
              <NumberField
                key={axis}
                label={label}
                min={MIN_SCENE_SIZE}
                max={MAX_SCENE_SIZE}
                value={inputs[axis].text}
                error={check.ok ? undefined : check.error}
                onChange={(text, unreadable) => {
                  setInputs((current) => ({ ...current, [axis]: { text, unreadable } }));
                }}
              />
            );
          })}
        </div>
        <p id={helpId} className="new-scene__help">
          256 au maximum par axe, limite du format .vox.
        </p>
        <div className="new-scene__presets" role="group" aria-label="Préréglages">
          {PRESETS.map((side) => (
            <Button
              key={side}
              label={`${String(side)}³`}
              variant="secondary"
              onClick={() => {
                setInputs(cubeInputs(side));
              }}
            />
          ))}
        </div>
      </fieldset>
      <div className="dialog__actions">
        <Button label="Annuler" variant="secondary" onClick={onClose} />
        <Button
          label="Créer la scène"
          variant="primary"
          type="submit"
          disabled={!valid}
          disabledReason="Corrigez les tailles signalées"
        />
      </div>
    </form>
  );
}

/**
 * Renders the "Nouvelle scène" dialog. "Créer la scène" replaces the scene being
 * edited (and its undo history) with an empty one, then the viewport shows it.
 *
 * @param props - See {@link NewSceneDialogProps}.
 * @returns The modal dialog.
 * @remarks Writes the editing store (`openScene`) and shows an info message on success,
 *   an error message if the scene model refuses the size.
 */
export function NewSceneDialog({ open, ...form }: NewSceneDialogProps) {
  return (
    <Dialog open={open} title="Nouvelle scène" onClose={form.onClose}>
      <NewSceneForm {...form} />
    </Dialog>
  );
}
