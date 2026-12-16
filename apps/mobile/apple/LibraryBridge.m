#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(TCGerLibrary, NSObject)
RCT_EXTERN_METHOD(invoke:(NSString *)action
                  payload:(NSString *)payload
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
@end
