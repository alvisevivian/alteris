#include "AlterisBridgeModule.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/MeshComponent.h"
#include "Components/LightComponent.h"
#include "Animation/MorphTarget.h"
#include "Camera/CameraActor.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonSerializer.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "Engine/SkeletalMesh.h"
#include "ImageCore.h"
#include "HAL/PlatformMisc.h"
#include "GameFramework/Actor.h"
#include "HAL/FileManager.h"
#include "ImageUtils.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/PackageName.h"
#include "UnrealClient.h"

void FAlterisBridgeModule::StartupModule()
{
    Directory = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_SESSION_DIR"));
    if (Directory.IsEmpty() || !IFileManager::Get().DirectoryExists(*Directory))
    {
        return;
    }
    UseWebRTC = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_PIXEL_STREAMING")) == TEXT("1");
    if (!UseWebRTC)
    {
        Screenshot = UGameViewportClient::OnScreenshotCaptured().AddRaw(this, &FAlterisBridgeModule::Capture);
    }
    Ticker = FTSTicker::GetCoreTicker().AddTicker(
        FTickerDelegate::CreateRaw(this, &FAlterisBridgeModule::Tick), 0.02f);
}

bool FAlterisBridgeModule::Tick(float DeltaSeconds)
{
    const FString Control = FPaths::Combine(Directory, TEXT("jaw.txt"));
    if (!IFileManager::Get().DirectoryExists(*Directory) ||
        (FDateTime::UtcNow() - IFileManager::Get().GetTimeStamp(*Control)).GetTotalSeconds() > 100)
    {
        FPlatformMisc::RequestExit(false);
        return false;
    }
    if (!GEngine || !GEngine->GameViewport) return true;
    UWorld* World = GEngine->GameViewport->GetWorld();
    if (!World || !World->HasBegunPlay()) return true;
    const FString Requested = FPaths::Combine(Directory, TEXT("stage-to-load.txt"));
    FString Map;
    if (FFileHelper::LoadFileToString(Map, *Requested) && IFileManager::Get().Delete(*Requested))
    {
        if (!Map.StartsWith(TEXT("/Game/")) || !FPackageName::DoesPackageExist(Map))
        {
            FFileHelper::SaveStringToFile(TEXT("The selected stage was not cooked into this package."),
                *FPaths::Combine(Directory, TEXT("error.txt")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            return false;
        }
        UGameplayStatics::OpenLevel(World, FName(*Map));
        return true;
    }
    if (StageWorld.Get() != World)
    {
        StageWorld = World;
        FaceMorphs.Reset();
        CurrentWeights.Reset();
        VisibleComponents.Reset();
        Colors.Reset();
        Camera.Reset();
        KeyLight.Reset();
        GEngine->GameViewport->EngineShowFlags.SetWireframe(false);
        CharacterFound = false;
    }
    if (!CharacterFound)
    {
        TArray<AActor*> Actors;
        UGameplayStatics::GetAllActorsWithTag(World, FName(TEXT("AlterisSubject")), Actors);
        if (Actors.Num() == 1)
        {
            TInlineComponentArray<USkeletalMeshComponent*> Meshes(Actors[0]);
            for (USkeletalMeshComponent* Mesh : Meshes)
            {
                if (const USkeletalMesh* Asset = Mesh->GetSkeletalMeshAsset())
                {
                    CharacterFound = true;
                    static const FName Names[] = {
                        TEXT("jawOpen"), TEXT("mouthClose"), TEXT("mouthFunnel"), TEXT("mouthPucker"),
                        TEXT("mouthStretchLeft"), TEXT("mouthStretchRight"), TEXT("mouthSmileLeft"),
                        TEXT("mouthSmileRight"), TEXT("mouthFrownLeft"), TEXT("mouthFrownRight"),
                        TEXT("browInnerUp"), TEXT("browDownLeft"), TEXT("browDownRight"),
                        TEXT("eyeBlinkLeft"), TEXT("eyeBlinkRight"),
                    };
                    for (const FName Name : Names)
                    {
                        if (Asset->FindMorphTarget(Name))
                        {
                            FaceMorphs.Add(Name, Mesh);
                        }
                    }
                    for (const UMorphTarget* Target : Asset->GetMorphTargets())
                    {
                        if (Target && Target->GetName().StartsWith(TEXT("AlterisCustomize_")))
                        {
                            FaceMorphs.Add(Target->GetFName(), Mesh);
                        }
                    }
                }
            }
            if (APlayerController* Controller = World->GetFirstPlayerController())
            {
                TArray<AActor*> FocusActors;
                UGameplayStatics::GetAllActorsWithTag(World, FName(TEXT("AlterisFaceFocus")), FocusActors);
                if (FocusActors.Num() == 1)
                {
                    if (ACameraActor* ActiveCamera = Cast<ACameraActor>(Controller->GetViewTarget()))
                    {
                        Camera = ActiveCamera;
                        OriginalCamera = ActiveCamera->GetActorTransform();
                        CameraFocus = FocusActors[0]->GetActorLocation();
                    }
                }
            }
            TArray<AActor*> Lights;
            UGameplayStatics::GetAllActorsWithTag(World, FName(TEXT("AlterisKeyLight")), Lights);
            if (Lights.Num() == 1)
            {
                if (ULightComponent* Light = Lights[0]->FindComponentByClass<ULightComponent>())
                {
                    KeyLight = Light;
                    LightIntensity = Light->Intensity;
                }
            }
            TArray<TSharedPtr<FJsonValue>> Layers;
            TInlineComponentArray<UMeshComponent*> Components(Actors[0]);
            for (UMeshComponent* Component : Components)
            {
                if (!Component->IsVisible())
                {
                    continue;
                }
                FString Name = Component->GetName();
                VisibleComponents.Add(Name, Component);
                TSharedRef<FJsonObject> Layer = MakeShared<FJsonObject>();
                Layer->SetStringField(TEXT("id"), Name);
                Layer->SetStringField(TEXT("type"), Component->GetClass()->GetName());
                TArray<TSharedPtr<FJsonValue>> Slots;
                for (const FName Slot : Component->GetMaterialSlotNames())
                {
                    Slots.Add(MakeShared<FJsonValueString>(Slot.ToString()));
                }
                Layer->SetArrayField(TEXT("material_slots"), Slots);
                static const FName ColorParameters[] = {
                    TEXT("AlterisSkinTint"), TEXT("AlterisEyeTint"), TEXT("AlterisHairTint"),
                };
                for (int32 Index = 0; Index < Component->GetNumMaterials(); ++Index)
                {
                    UMaterialInterface* Material = Component->GetMaterial(Index);
                    if (!Material)
                    {
                        continue;
                    }
                    UMaterialInstanceDynamic* Dynamic = nullptr;
                    for (const FName Name : ColorParameters)
                    {
                        FLinearColor Original;
                        if (Material->GetVectorParameterValue(FMaterialParameterInfo(Name), Original))
                        {
                            if (!Dynamic)
                            {
                                Dynamic = Component->CreateDynamicMaterialInstance(Index);
                            }
                            if (Dynamic)
                            {
                                Colors.FindOrAdd(Name).Add({Dynamic, Original});
                            }
                        }
                    }
                }
                if (USkeletalMeshComponent* Skeletal = Cast<USkeletalMeshComponent>(Component))
                {
                    Layer->SetNumberField(TEXT("bones"), Skeletal->GetNumBones());
                }
                Layers.Add(MakeShared<FJsonValueObject>(Layer));
            }
            if (CharacterFound)
            {
                TSharedRef<FJsonObject> Inspection = MakeShared<FJsonObject>();
                Inspection->SetArrayField(TEXT("components"), Layers);
                TArray<TSharedPtr<FJsonValue>> Morphs;
                for (const auto& Pair : FaceMorphs)
                {
                    Morphs.Add(MakeShared<FJsonValueString>(Pair.Key.ToString()));
                }
                Inspection->SetArrayField(TEXT("morph_targets"), Morphs);
                Inspection->SetBoolField(TEXT("camera"), Camera.IsValid());
                Inspection->SetBoolField(TEXT("light"), KeyLight.IsValid());
                TSharedRef<FJsonObject> ColorOptions = MakeShared<FJsonObject>();
                for (const auto& Pair : Colors)
                {
                    ColorOptions->SetStringField(Pair.Key.ToString(), TEXT("#") + Pair.Value[0].Original.ToFColor(true).ToHex().Left(6));
                }
                Inspection->SetObjectField(TEXT("colors"), ColorOptions);
                FString Json;
                const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Json);
                FJsonSerializer::Serialize(Inspection, Writer);
                FFileHelper::SaveStringToFile(Json, *FPaths::Combine(Directory, TEXT("stage.json")),
                    FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            }
        }
        if (!CharacterFound)
        {
            FFileHelper::SaveStringToFile(TEXT("The cooked map needs one AlterisSubject actor with a skeletal mesh."),
                *FPaths::Combine(Directory, TEXT("error.txt")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            return false;
        }
    }
    FString PoseJson;
    TSharedPtr<FJsonObject> Pose;
    if (FFileHelper::LoadFileToString(PoseJson, *FPaths::Combine(Directory, TEXT("pose.json"))))
    {
        const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(PoseJson);
        FJsonSerializer::Deserialize(Reader, Pose);
    }
    const TSharedPtr<FJsonObject>* Look = nullptr;
    const TSharedPtr<FJsonObject>* Shape = nullptr;
    if (Pose.IsValid() && Pose->TryGetObjectField(TEXT("look"), Look))
    {
        (*Look)->TryGetObjectField(TEXT("custom"), Shape);
        ApplyLook(*Look);
    }
    const float BlinkPhase = FMath::Fmod(World->GetTimeSeconds(), 4.7f);
    const float Blink = FMath::Max(0.f, 1.f - FMath::Abs(BlinkPhase - 4.2f) / .11f);
    for (const auto& Pair : FaceMorphs)
    {
        if (USkeletalMeshComponent* Mesh = Pair.Value.Get())
        {
            double Weight = 0.0;
            if (Pair.Key == FName(TEXT("eyeBlinkLeft")) || Pair.Key == FName(TEXT("eyeBlinkRight")))
            {
                Weight = Blink;
            }
            else if (Pair.Key.ToString().StartsWith(TEXT("AlterisCustomize_")))
            {
                if (Shape)
                {
                    (*Shape)->TryGetNumberField(Pair.Key.ToString(), Weight);
                }
            }
            else if (Pose.IsValid())
            {
                Pose->TryGetNumberField(Pair.Key.ToString(), Weight);
            }
            else if (Pair.Key == FName(TEXT("jawOpen")))
            {
                FString Value;
                if (FFileHelper::LoadFileToString(Value, *Control))
                {
                    Weight = FCString::Atof(*Value);
                }
            }
            float& Current = CurrentWeights.FindOrAdd(Pair.Key);
            Current = FMath::FInterpTo(Current, FMath::Clamp(static_cast<float>(Weight), 0.f, 1.f), DeltaSeconds, 20.f);
            Mesh->SetMorphTarget(Pair.Key, Current);
        }
    }
    const TArray<TSharedPtr<FJsonValue>>* Hidden = nullptr;
    if (Pose.IsValid() && Pose->TryGetArrayField(TEXT("hidden"), Hidden))
    {
        TSet<FString> Names;
        for (const auto& Value : *Hidden)
        {
            Names.Add(Value->AsString());
        }
        for (const auto& Pair : VisibleComponents)
        {
            if (UMeshComponent* Component = Pair.Value.Get())
            {
                Component->SetVisibility(!Names.Contains(Pair.Key));
            }
        }
    }
    CaptureElapsed += DeltaSeconds;
    if (!UseWebRTC && CaptureElapsed >= .125f && !FScreenshotRequest::IsScreenshotRequested())
    {
        CaptureElapsed = 0.f;
        AwaitingFrame = true;
        FScreenshotRequest::RequestScreenshot(false);
    }
    return true;
}

void FAlterisBridgeModule::ApplyLook(const TSharedPtr<FJsonObject>& Look)
{
    bool Wireframe = false;
    Look->TryGetBoolField(TEXT("wireframe"), Wireframe);
    GEngine->GameViewport->EngineShowFlags.SetWireframe(Wireframe);
    if (ULightComponent* Light = KeyLight.Get())
    {
        double Factor = 1.0;
        Look->TryGetNumberField(TEXT("light"), Factor);
        Light->SetIntensity(LightIntensity * FMath::Clamp(static_cast<float>(Factor), 0.f, 3.f));
    }
    const TSharedPtr<FJsonObject>* Changes = nullptr;
    Look->TryGetObjectField(TEXT("colors"), Changes);
    for (const auto& Pair : Colors)
    {
        FString Hex;
        const bool Override = Changes && (*Changes)->TryGetStringField(Pair.Key.ToString(), Hex);
        for (const FColorBinding& Binding : Pair.Value)
        {
            if (UMaterialInstanceDynamic* Material = Binding.Material.Get())
            {
                const FLinearColor Value = Override ? FLinearColor::FromSRGBColor(FColor::FromHex(Hex)) : Binding.Original;
                Material->SetVectorParameterValue(Pair.Key, Value);
            }
        }
    }
    const TSharedPtr<FJsonObject>* View = nullptr;
    if (ACameraActor* Actor = Camera.Get())
    {
        if (!Look->TryGetObjectField(TEXT("camera"), View))
        {
            Actor->SetActorTransform(OriginalCamera);
            return;
        }
        double Yaw = 0.0, Pitch = 0.0, Zoom = 1.0, PanX = 0.0, PanY = 0.0;
        (*View)->TryGetNumberField(TEXT("yaw"), Yaw);
        (*View)->TryGetNumberField(TEXT("pitch"), Pitch);
        (*View)->TryGetNumberField(TEXT("zoom"), Zoom);
        (*View)->TryGetNumberField(TEXT("pan_x"), PanX);
        (*View)->TryGetNumberField(TEXT("pan_y"), PanY);
        if (FMath::IsNearlyZero(Yaw) && FMath::IsNearlyZero(Pitch) && FMath::IsNearlyEqual(Zoom, 1.0)
            && FMath::IsNearlyZero(PanX) && FMath::IsNearlyZero(PanY))
        {
            Actor->SetActorTransform(OriginalCamera);
            return;
        }
        const FVector Offset = OriginalCamera.GetLocation() - CameraFocus;
        const FVector Pan = Offset.Size() * .25 * OriginalCamera.TransformVectorNoScale(FVector(0, PanX, PanY));
        const FVector Position = CameraFocus + Pan + FRotator(Pitch, Yaw, 0).RotateVector(Offset) / FMath::Clamp(Zoom, .5, 3.0);
        const FRotator Rotation = (CameraFocus + Pan - Position).Rotation();
        Actor->SetActorLocationAndRotation(Position, Rotation);
    }
}

void FAlterisBridgeModule::Capture(int32 Width, int32 Height, const TArray<FColor>& Pixels)
{
    if (!AwaitingFrame || Width < 1 || Height < 1 || Pixels.Num() != Width * Height) return;
    AwaitingFrame = false;
    TArray64<uint8> Encoded;
    if (FImageUtils::CompressImage(Encoded, TEXT("jpg"), FImageView(Pixels.GetData(), Width, Height, EGammaSpace::sRGB), 80))
    {
        const FString Temp = FPaths::Combine(Directory, TEXT("frame.tmp"));
        const FString Frame = FPaths::Combine(Directory, TEXT("frame.jpg"));
        if (FFileHelper::SaveArrayToFile(Encoded, *Temp))
        {
            IFileManager::Get().Move(*Frame, *Temp, true);
        }
    }
}

void FAlterisBridgeModule::ShutdownModule()
{
    if (Ticker.IsValid()) FTSTicker::GetCoreTicker().RemoveTicker(Ticker);
    if (Screenshot.IsValid()) UGameViewportClient::OnScreenshotCaptured().Remove(Screenshot);
}

IMPLEMENT_MODULE(FAlterisBridgeModule, AlterisBridge)
