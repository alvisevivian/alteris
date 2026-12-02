#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "AlterisSpeechSource.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FAlterisSpeechClipEvent, const FString&, ClipId, const FString&, WavPath);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FAlterisSpeechCancelEvent, const FString&, ClipId);

UCLASS(ClassGroup=(Alteris), meta=(BlueprintSpawnableComponent))
class ALTERISBRIDGE_API UAlterisSpeechSource : public UActorComponent
{
    GENERATED_BODY()

public:
    UAlterisSpeechSource();

    UPROPERTY(BlueprintAssignable, Category="Alteris")
    FAlterisSpeechClipEvent OnSpeechClip;

    UPROPERTY(BlueprintAssignable, Category="Alteris")
    FAlterisSpeechCancelEvent OnSpeechCancelled;

    UFUNCTION(BlueprintCallable, Category="Alteris")
    void ReportSpeechStarted(const FString& ClipId);

    UFUNCTION(BlueprintCallable, Category="Alteris")
    void ReportSpeechFinished(const FString& ClipId, bool Succeeded);

protected:
    void BeginPlay() override;
    void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;

private:
    void Mark(const FString& ClipId, const TCHAR* State) const;
    FString Directory;
    FString ActiveClip;
    bool Ready = false;
};
