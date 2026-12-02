#include "AlterisSpeechSource.h"

#include "GameFramework/Actor.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"

UAlterisSpeechSource::UAlterisSpeechSource()
{
    PrimaryComponentTick.bCanEverTick = true;
    PrimaryComponentTick.TickInterval = .025f;
}

void UAlterisSpeechSource::BeginPlay()
{
    Super::BeginPlay();
    Directory = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_SESSION_DIR"));
    if (!GetOwner()->ActorHasTag(FName(TEXT("AlterisSubject"))) || Directory.IsEmpty())
    {
        SetComponentTickEnabled(false);
    }
}

void UAlterisSpeechSource::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
    Super::TickComponent(DeltaTime, TickType, TickFunction);
    if (!Ready && OnSpeechClip.IsBound() && OnSpeechCancelled.IsBound())
    {
        Ready = FFileHelper::SaveStringToFile(TEXT("ready"), *FPaths::Combine(Directory, TEXT("speech-ready.txt")));
    }
    if (!Ready)
    {
        return;
    }
    if (!ActiveClip.IsEmpty())
    {
        const FString CancelPath = FPaths::Combine(Directory, ActiveClip + TEXT(".cancel"));
        if (IFileManager::Get().FileExists(*CancelPath))
        {
            const FString Cancelled = ActiveClip;
            ActiveClip.Reset();
            OnSpeechCancelled.Broadcast(Cancelled);
            Mark(Cancelled, TEXT("cancelled"));
        }
        return;
    }
    FString Id;
    FGuid Guid;
    const FString Request = FPaths::Combine(Directory, TEXT("speech-request.txt"));
    if (!FFileHelper::LoadFileToString(Id, *Request) || !FGuid::ParseExact(Id, EGuidFormats::DigitsWithHyphens, Guid))
    {
        return;
    }
    const FString Wav = FPaths::Combine(Directory, Id + TEXT(".wav"));
    if (IFileManager::Get().FileExists(*Wav) && IFileManager::Get().Delete(*Request))
    {
        if (IFileManager::Get().FileExists(*FPaths::Combine(Directory, Id + TEXT(".cancel"))))
        {
            Mark(Id, TEXT("cancelled"));
            return;
        }
        ActiveClip = Id;
        OnSpeechClip.Broadcast(Id, Wav);
    }
}

void UAlterisSpeechSource::Mark(const FString& ClipId, const TCHAR* State) const
{
    FFileHelper::SaveStringToFile(TEXT("ok"), *FPaths::Combine(Directory, ClipId + TEXT(".") + State));
}

void UAlterisSpeechSource::ReportSpeechStarted(const FString& ClipId)
{
    if (ActiveClip == ClipId)
    {
        Mark(ClipId, TEXT("playing"));
    }
}

void UAlterisSpeechSource::ReportSpeechFinished(const FString& ClipId, bool Succeeded)
{
    if (ActiveClip == ClipId)
    {
        ActiveClip.Reset();
        Mark(ClipId, Succeeded ? TEXT("finished") : TEXT("failed"));
    }
}
