package com.famora.mobile

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class FamoraNativePackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    when (name) {
      "FamoraNative" -> FamoraNativeModule(reactContext)
      "FamoraTools" -> ToolsNativeModule(reactContext)
      else -> null
    }
  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
    mapOf("FamoraNative" to FamoraNativeModule::class.java.name, "FamoraTools" to ToolsNativeModule::class.java.name)
      .mapValues { (name, type) -> ReactModuleInfo(name, type, false, false, false, false) }
  }
}
