import { createColorPicker } from '../../../src/components/shared/color-picker';
import { provideColorPicker } from '../../../src/components/shared/provided-color-picker';

// Import it in a test that opens a tool's Color entry without an editor.
provideColorPicker(createColorPicker);
