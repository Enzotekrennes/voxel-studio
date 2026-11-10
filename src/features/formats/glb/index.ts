/**
 * Public API of the `.glb` export: the file action to plug into the editor shell, the
 * generation of the file, and the constants of the file format. Other features import
 * from here only.
 */
export { DEFAULT_GLB_FILE_NAME, downloadGlb, exportGlb } from './export-glb-action';
export {
  GLB_FORMAT_VERSION,
  GLB_GENERATOR,
  GLB_MATERIAL_NAME,
  VOXEL_SIZE_METERS,
  buildStepsScene,
  generateGlb,
  stepNodeName,
  type GlbGenerationResult,
  type GlbSceneExtras,
} from './glb-builder';
