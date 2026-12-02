"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Codegen spec of the `GravixRtc` TurboModule (Android: Kotlin, iOS: Obj-C++).
 *
 * Keep this file free of imports other than `react-native`: the codegen parser
 * reads it statically.
 */
import { TurboModuleRegistry } from 'react-native';

/*
 * Free-form objects are typed as the bare `Object` (codegen:
 * GenericObjectTypeAnnotation, same as `CodegenTypes.UnsafeObject`). RN 0.79's
 * codegen parser does not understand the `CodegenTypes.*` namespace and RN
 * 0.88's typings block the `react-native/Libraries/Types/CodegenTypes` deep
 * import, so this is the one form both accept.
 */

export default TurboModuleRegistry.get('GravixRtc');
//# sourceMappingURL=NativeGravixRtc.js.map